import { LIMITS } from '@balligh/shared';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { audit } from '../lib/audit.ts';
import { requireAdmin } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { NOT_A_PROBLEM } from '../services/ai.ts';
import {
  addSample, CONDITIONS, experimentResults, importFromReports, METHODS, progress, resetFailed, resultsCsv, startExperiment,
} from '../services/experiments.ts';
import { sendCsv } from './org.ts';

/** The research experiment (SPEC pages 41–43), for system admins. */
export const experimentsRouter = Router();
experimentsRouter.use(requireAdmin);

const idParam = z.coerce.number().int().positive();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITS.maxImageBytes, files: 1 } });

const experimentSchema = z.object({
  name: z.string().trim().min(3, 'validation.nameMin').max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  model: z.string().trim().min(3).max(60).default(config.GEMINI_MODEL),
  temperature: z.number().min(0).max(1).default(0),
  repeats: z.number().int().min(1).max(3).default(1),
  methods: z.array(z.enum(METHODS as [string, ...string[]])).min(2).default(['IMAGE', 'IMAGE_TEXT']),
  thinking: z.enum(['default', 'low']).default('default'),
});

async function load(id: number) {
  const exp = await prisma.experiment.findUnique({ where: { id } });
  if (!exp) throw HttpError.notFound();
  return exp;
}

const editable = async (id: number) => {
  const runs = await prisma.experimentRun.count({ where: { experimentId: id } });
  if (runs) throw HttpError.conflict('experiments.locked');
};

experimentsRouter.get('/', async (_req, res) => {
  const rows = await prisma.experiment.findMany({ orderBy: { id: 'desc' }, include: { _count: { select: { samples: true, runs: true } } } });
  res.json({ experiments: await Promise.all(rows.map(async ({ _count, ...e }) => ({ ...e, samplesCount: _count.samples, runsCount: _count.runs, progress: await progress(e.id) }))) });
});

experimentsRouter.post('/', async (req, res) => {
  const input = experimentSchema.parse(req.body);
  const exp = await prisma.experiment.create({ data: { ...input, description: input.description ?? null } });
  await audit(req, 'experiment.create', 'Experiment', exp.id, null, input);
  res.status(201).json({ experiment: exp });
});

experimentsRouter.get('/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const exp = await load(id);
  const samples = await prisma.experimentSample.findMany({ where: { experimentId: id }, orderBy: { id: 'desc' } });
  res.json({
    experiment: exp,
    progress: await progress(id),
    samples: samples.map((s) => ({ ...s, imageUrl: `/uploads/${s.imagePath}` })),
  });
});

/** Settings can change until the first run; after that the experiment is fixed (its results depend on them). */
experimentsRouter.patch('/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await load(id);
  await editable(id);
  const input = experimentSchema.partial().parse(req.body);
  res.json({ experiment: await prisma.experiment.update({ where: { id }, data: input }) });
});

experimentsRouter.delete('/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const exp = await load(id);
  if (exp.status === 'RUNNING' && (await progress(id)).running) throw HttpError.conflict('experiments.running');
  await prisma.experiment.delete({ where: { id } });
  await audit(req, 'experiment.delete', 'Experiment', id, { name: exp.name }, null);
  res.status(204).end();
});

const sampleSchema = z.object({
  description: z.string().trim().min(LIMITS.descriptionMin, 'validation.descriptionMin').max(LIMITS.descriptionMax),
  trueCategory: z.string().trim().max(40),
  condition: z.enum(CONDITIONS).default('NORMAL'),
  notes: z.string().trim().max(255).optional().nullable(),
});

async function checkCategory(code: string) {
  if (code === NOT_A_PROBLEM) return;
  if (!(await prisma.category.findUnique({ where: { code } }))) throw HttpError.badRequest('reports.unknownCategory');
}

experimentsRouter.post('/:id/samples', (req, res, next) => upload.single('image')(req, res, (err: unknown) => {
  if (err instanceof multer.MulterError) return next(HttpError.badRequest('reports.imageTooLarge'));
  next(err);
}), async (req, res) => {
  const id = idParam.parse(req.params.id);
  await load(id);
  await editable(id);
  if (!req.file) throw HttpError.badRequest('reports.imageRequired');
  const input = sampleSchema.parse(req.body);
  await checkCategory(input.trueCategory);
  const sample = await addSample(id, req.file.buffer, input);
  res.status(201).json({ sample: { ...sample, imageUrl: `/uploads/${sample.imagePath}` } });
});

experimentsRouter.patch('/:id/samples/:sampleId', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await editable(id);
  const input = sampleSchema.partial().parse(req.body);
  if (input.trueCategory) await checkCategory(input.trueCategory);
  const r = await prisma.experimentSample.updateMany({ where: { id: idParam.parse(req.params.sampleId), experimentId: id }, data: input });
  if (!r.count) throw HttpError.notFound();
  res.status(204).end();
});

experimentsRouter.delete('/:id/samples/:sampleId', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await editable(id);
  const r = await prisma.experimentSample.deleteMany({ where: { id: idParam.parse(req.params.sampleId), experimentId: id } });
  if (!r.count) throw HttpError.notFound();
  res.status(204).end();
});

experimentsRouter.post('/:id/import', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await load(id);
  await editable(id);
  const { perCategory } = z.object({ perCategory: z.number().int().min(1).max(200).default(20) }).parse(req.body);
  const result = await importFromReports(id, { perCategory });
  await audit(req, 'experiment.import', 'Experiment', id, null, result);
  res.json(result);
});

/** Start, or resume after an interruption: only (run, sample) pairs without a result are processed. */
experimentsRouter.post('/:id/run', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await load(id);
  await audit(req, 'experiment.run', 'Experiment', id);
  await startExperiment(id);
  res.status(202).json({ progress: await progress(id) });
});

/** Runs the failed classifications again (after a quota problem, for example). */
experimentsRouter.post('/:id/retry-failed', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await load(id);
  if ((await progress(id)).running) throw HttpError.conflict('experiments.running');
  const cleared = await resetFailed(id);
  await audit(req, 'experiment.retryFailed', 'Experiment', id, null, { cleared });
  await startExperiment(id);
  res.status(202).json({ cleared, progress: await progress(id) });
});

experimentsRouter.get('/:id/progress', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const exp = await load(id);
  res.json({ status: exp.status, error: exp.error, progress: await progress(id) });
});

experimentsRouter.get('/:id/results', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await load(id);
  res.json(await experimentResults(id));
});

experimentsRouter.get('/:id/results.csv', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const exp = await load(id);
  sendCsv(res, `balligh-experiment-${id}.csv`, await resultsCsv(exp.id));
});
