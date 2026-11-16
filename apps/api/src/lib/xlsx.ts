/**
 * A small Excel (.xlsx) writer with native charts — no heavy dependency, only fflate for the zip.
 *
 * It writes real SpreadsheetML: right-to-left sheets, styled cells, merged titles, frozen headers,
 * filters, data bars and native Excel charts (bar, column, line, doughnut) whose series point at the
 * sheet's own cells, so the charts stay live if the user edits the numbers.
 */
import { strToU8, zipSync } from 'fflate';

// ───────── Cells and styles ─────────

export type Style =
  | 'title' | 'subtitle' | 'section' | 'header' | 'text' | 'textWrap' | 'textBold' | 'int' | 'dec' | 'pct' | 'date' | 'datetime'
  | 'kpiLabel' | 'kpiValue' | 'kpiValuePct' | 'kpiValueDec' | 'kpiNote' | 'note' | 'insight' | 'totalLabel' | 'totalInt' | 'totalPct'
  | 'good' | 'bad' | 'warn' | 'muted';

export type CellValue = string | number | Date | null | undefined;
/** A plain value, or a value/formula with a style. */
export type Cell = CellValue | { v?: CellValue; f?: string; s?: Style };
export type Row = Cell[];

export type ChartSpec = {
  type: 'bar' | 'column' | 'line' | 'doughnut';
  title: string;
  /** Top-left and bottom-right cells of the chart frame, 0-based [col, row]. */
  from: [number, number]; to: [number, number];
  /** Category labels: sheet range and the values (for the chart cache). */
  categories: { ref: string; values: string[] };
  series: { name: string; nameRef?: string; ref: string; values: number[]; color: string }[];
  /** One colour per point (single-series bar/column/doughnut). */
  pointColors?: string[];
  showValues?: boolean;
  /** Format of the value labels / axis, e.g. '0%' or '#,##0'. */
  numFmt?: string;
};

export type Sheet = {
  name: string;
  tabColor?: string;
  /** Column widths in characters, left to right (A, B, …). */
  cols: number[];
  rows: Row[];
  rowHeights?: Record<number, number>;
  merges?: string[];
  /** Freeze rows above / columns before this cell, e.g. 'B2'. */
  freeze?: string;
  autoFilter?: string;
  dataBars?: { ref: string; color: string }[];
  charts?: ChartSpec[];
  landscape?: boolean;
  /** Print the whole sheet on one page. */
  onePage?: boolean;
};

const BRAND = '1C4F39';
const BRAND_LIGHT = 'EEF5F0';
const SURFACE = 'F6F4EE';
const LINE = 'DCD8CC';
const FONT = 'Arial';

/** name → [fontId, fillId, borderId, numFmtId, alignment] */
const STYLES: Record<Style, [number, number, number, number, string]> = {
  text: [0, 0, 1, 0, '<alignment vertical="center"/>'],
  textWrap: [0, 0, 1, 0, '<alignment vertical="top" wrapText="1"/>'],
  textBold: [1, 0, 1, 0, '<alignment vertical="center"/>'],
  title: [2, 0, 0, 0, '<alignment vertical="center"/>'],
  subtitle: [4, 0, 0, 0, '<alignment vertical="center"/>'],
  section: [6, 0, 2, 0, '<alignment vertical="center"/>'],
  header: [3, 2, 1, 0, '<alignment horizontal="center" vertical="center" wrapText="1"/>'],
  int: [0, 0, 1, 3, '<alignment horizontal="center" vertical="center"/>'],
  dec: [0, 0, 1, 164, '<alignment horizontal="center" vertical="center"/>'],
  pct: [0, 0, 1, 9, '<alignment horizontal="center" vertical="center"/>'],
  date: [0, 0, 1, 165, '<alignment horizontal="center" vertical="center"/>'],
  datetime: [0, 0, 1, 166, '<alignment horizontal="center" vertical="center"/>'],
  kpiLabel: [1, 3, 1, 0, '<alignment vertical="center" wrapText="1"/>'],
  kpiValue: [5, 3, 1, 3, '<alignment horizontal="center" vertical="center"/>'],
  kpiValuePct: [5, 3, 1, 9, '<alignment horizontal="center" vertical="center"/>'],
  kpiValueDec: [5, 3, 1, 164, '<alignment horizontal="center" vertical="center"/>'],
  kpiNote: [4, 3, 1, 0, '<alignment vertical="center" wrapText="1"/>'],
  note: [4, 0, 0, 0, '<alignment vertical="top" wrapText="1"/>'],
  insight: [7, 4, 0, 0, '<alignment vertical="center" wrapText="1" indent="1"/>'],
  totalLabel: [1, 3, 2, 0, '<alignment vertical="center"/>'],
  totalInt: [1, 3, 2, 3, '<alignment horizontal="center" vertical="center"/>'],
  totalPct: [1, 3, 2, 9, '<alignment horizontal="center" vertical="center"/>'],
  good: [8, 0, 1, 0, '<alignment horizontal="center" vertical="center"/>'],
  bad: [9, 0, 1, 0, '<alignment horizontal="center" vertical="center"/>'],
  warn: [10, 0, 1, 0, '<alignment horizontal="center" vertical="center"/>'],
  muted: [4, 0, 1, 0, '<alignment vertical="center"/>'],
};
const STYLE_NAMES = Object.keys(STYLES) as Style[];
const styleId = (s: Style) => STYLE_NAMES.indexOf(s) + 1; // 0 is the default cell format

function stylesXml() {
  const font = (sz: number, opts: { b?: boolean; color?: string } = {}) =>
    `<font>${opts.b ? '<b/>' : ''}<sz val="${sz}"/><color rgb="FF${opts.color ?? '1F2A24'}"/><name val="${FONT}"/><family val="2"/></font>`;
  const fonts = [
    font(11), font(11, { b: true }), font(20, { b: true, color: BRAND }), font(11, { b: true, color: 'FFFFFF' }),
    font(10, { color: '6B7280' }), font(18, { b: true, color: BRAND }), font(13, { b: true, color: BRAND }), font(11, { color: '17402F' }),
    font(11, { b: true, color: '15803D' }), font(11, { b: true, color: 'B91C1C' }), font(11, { b: true, color: 'B45309' }),
  ];
  const fill = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', fill(BRAND), fill(SURFACE), fill(BRAND_LIGHT)];
  const side = (tag: string, style?: string, rgb = LINE) => (style ? `<${tag} style="${style}"><color rgb="FF${rgb}"/></${tag}>` : `<${tag}/>`);
  const borders = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    `<border>${side('left', 'thin')}${side('right', 'thin')}${side('top', 'thin')}${side('bottom', 'thin')}<diagonal/></border>`,
    `<border><left/><right/><top/>${side('bottom', 'medium', BRAND)}<diagonal/></border>`,
  ];
  const xfs = STYLE_NAMES.map((n) => {
    const [f, fi, b, nf, al] = STYLES[n];
    // Arabic text reads right-to-left inside the cell too (numbers and % stay in place).
    const align = al.replace('<alignment ', '<alignment readingOrder="2" ');
    return `<xf numFmtId="${nf}" fontId="${f}" fillId="${fi}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/><numFmt numFmtId="166" formatCode="yyyy-mm-dd hh:mm"/></numFmts>
<fonts count="${fonts.length}">${fonts.join('')}</fonts>
<fills count="${fills.length}">${fills.join('')}</fills>
<borders count="${borders.length}">${borders.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${xfs.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xfs.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

// ───────── Helpers ─────────

export function colName(i: number) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
/** 'A1'-style address, 0-based column and row. */
export const addr = (col: number, row: number) => `${colName(col)}${row + 1}`;
/** Absolute range on a sheet, for formulas and charts: 'Sheet'!$A$2:$A$9 */
export const sheetRange = (sheet: string, c1: number, r1: number, c2: number, r2: number) =>
  `'${sheet.replace(/'/g, "''")}'!$${colName(c1)}$${r1 + 1}:$${colName(c2)}$${r2 + 1}`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // Characters XML 1.0 does not allow.
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/** Excel's date serial in local time (what the user sees in the app). */
const serial = (d: Date) => (d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000 + 25569;

function cellXml(cell: Cell, ref: string) {
  const c = cell !== null && typeof cell === 'object' && !(cell instanceof Date) ? cell : { v: cell };
  const v = c.v;
  let style = c.s;
  if (!style && v instanceof Date) style = 'datetime';
  const s = style ? ` s="${styleId(style)}"` : '';
  if (c.f) {
    const cached = typeof v === 'number' && Number.isFinite(v) ? `<v>${v}</v>` : '';
    return `<c r="${ref}"${s}><f>${esc(c.f)}</f>${cached}</c>`;
  }
  if (v === null || v === undefined || v === '') return style ? `<c r="${ref}"${s}/>` : '';
  if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}"${s}/>`;
  if (v instanceof Date) return `<c r="${ref}"${s}><v>${serial(v)}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
}

function sheetXml(sheet: Sheet, hasDrawing: boolean) {
  const lastCol = Math.max(sheet.cols.length, ...sheet.rows.map((r) => r.length)) - 1;
  const rows = sheet.rows.map((row, r) => {
    const ht = sheet.rowHeights?.[r];
    const cells = row.map((c, i) => cellXml(c, addr(i, r))).join('');
    return `<row r="${r + 1}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${cells}</row>`;
  }).join('');
  let pane = '';
  if (sheet.freeze) {
    const m = /^([A-Z]+)(\d+)$/.exec(sheet.freeze)!;
    const xSplit = m[1].split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const ySplit = Number(m[2]) - 1;
    const active = xSplit && ySplit ? 'bottomRight' : ySplit ? 'bottomLeft' : 'topRight';
    pane = `<pane${xSplit ? ` xSplit="${xSplit}"` : ''}${ySplit ? ` ySplit="${ySplit}"` : ''} topLeftCell="${sheet.freeze}" activePane="${active}" state="frozen"/>`;
  }
  const cols = sheet.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  const bars = (sheet.dataBars ?? []).map((b, i) =>
    `<conditionalFormatting sqref="${b.ref}"><cfRule type="dataBar" priority="${i + 1}"><dataBar><cfvo type="num" val="0"/><cfvo type="max"/><color rgb="FF${b.color}"/></dataBar></cfRule></conditionalFormatting>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr>${sheet.tabColor ? `<tabColor rgb="FF${sheet.tabColor}"/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${addr(Math.max(0, lastCol), Math.max(0, sheet.rows.length - 1))}"/>
<sheetViews><sheetView rightToLeft="1" showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
${cols ? `<cols>${cols}</cols>` : ''}
<sheetData>${rows}</sheetData>
${sheet.autoFilter ? `<autoFilter ref="${sheet.autoFilter}"/>` : ''}
${merges}${bars}
<printOptions horizontalCentered="1"/>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="${sheet.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="${sheet.onePage ? 1 : 0}"/>
<headerFooter><oddFooter>&amp;C&amp;P / &amp;N</oddFooter></headerFooter>
${hasDrawing ? '<drawing r:id="rId1"/>' : ''}
</worksheet>`;
}

// ───────── Charts ─────────

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const solid = (rgb: string) => `<a:solidFill><a:srgbClr val="${rgb.replace('#', '').toUpperCase()}"/></a:solidFill>`;
const text = (sz: number, bold = false, color = '374151') =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="${bold ? 1 : 0}">${solid(color)}<a:latin typeface="${FONT}"/><a:cs typeface="${FONT}"/></a:defRPr></a:pPr><a:endParaRPr lang="ar-SA"/></a:p></c:txPr>`;

function strCache(values: string[]) {
  return `<c:strCache><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('')}</c:strCache>`;
}
function numCache(values: number[], fmt: string) {
  return `<c:numCache><c:formatCode>${esc(fmt)}</c:formatCode><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache>`;
}

function chartXml(ch: ChartSpec) {
  const fmt = ch.numFmt ?? '#,##0';
  const isPie = ch.type === 'doughnut';
  const isLine = ch.type === 'line';
  const labels = ch.showValues ?? !isLine;
  const dLbls = labels
    ? `<c:dLbls><c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${text(900, true, '1F2A24')}${isPie ? '' : `<c:dLblPos val="${isLine ? 't' : 'outEnd'}"/>`}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>${isPie ? '<c:showLeaderLines val="0"/>' : ''}</c:dLbls>`
    : '';
  const series = ch.series.map((s, i) => {
    const tx = s.nameRef
      ? `<c:tx><c:strRef><c:f>${esc(s.nameRef)}</c:f>${strCache([s.name])}</c:strRef></c:tx>`
      : `<c:tx><c:v>${esc(s.name)}</c:v></c:tx>`;
    const spPr = isLine
      ? `<c:spPr><a:ln w="28575" cap="rnd">${solid(s.color)}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr>${solid(s.color)}<a:ln w="9525">${solid('FFFFFF')}</a:ln></c:spPr></c:marker>`
      : `<c:spPr>${solid(s.color)}${isPie ? `<a:ln w="19050">${solid('FFFFFF')}</a:ln>` : ''}</c:spPr>${isPie ? '' : '<c:invertIfNegative val="0"/>'}`;
    const points = ch.pointColors && ch.series.length === 1
      ? ch.pointColors.map((col, p) => `<c:dPt><c:idx val="${p}"/>${isPie ? '' : '<c:invertIfNegative val="0"/>'}<c:bubble3D val="0"/><c:spPr>${solid(col)}${isPie ? `<a:ln w="19050">${solid('FFFFFF')}</a:ln>` : ''}</c:spPr></c:dPt>`).join('')
      : '';
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx}${spPr}${points}${dLbls}`
      + `<c:cat><c:strRef><c:f>${esc(ch.categories.ref)}</c:f>${strCache(ch.categories.values)}</c:strRef></c:cat>`
      + `<c:val><c:numRef><c:f>${esc(s.ref)}</c:f>${numCache(s.values, fmt)}</c:numRef></c:val>`
      + `${isLine ? '<c:smooth val="0"/>' : ''}</c:ser>`;
  }).join('');

  const axes = `
<c:catAx><c:axId val="10"/><c:scaling><c:orientation val="${ch.type === 'bar' ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${ch.type === 'bar' ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525">${solid(LINE)}</a:ln></c:spPr>${text(900)}<c:crossAx val="20"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>
<c:valAx><c:axId val="20"/><c:scaling><c:orientation val="minMax"/><c:min val="0"/></c:scaling><c:delete val="${labels && ch.type !== 'line' ? 1 : 0}"/><c:axPos val="${ch.type === 'bar' ? 'b' : 'l'}"/><c:majorGridlines><c:spPr><a:ln w="6350">${solid('ECE9E1')}</a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${text(900, false, '6B7280')}<c:crossAx val="10"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;

  let plot: string;
  if (isPie) plot = `<c:doughnutChart><c:varyColors val="1"/>${series}<c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>`;
  else if (isLine) plot = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series}<c:marker val="1"/><c:axId val="10"/><c:axId val="20"/></c:lineChart>${axes}`;
  else plot = `<c:barChart><c:barDir val="${ch.type === 'bar' ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series}<c:gapWidth val="55"/>${ch.series.length > 1 ? '<c:overlap val="-10"/>' : ''}<c:axId val="10"/><c:axId val="20"/></c:barChart>${axes}`;

  const legend = isPie || ch.series.length > 1
    ? `<c:legend><c:legendPos val="${isPie ? 'r' : 't'}"/><c:overlay val="0"/>${text(1000)}</c:legend>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="${C}" xmlns:a="${A}" xmlns:r="${R}"><c:roundedCorners val="0"/>
<c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="1"/></a:pPr><a:r><a:rPr lang="ar-SA" sz="1300" b="1">${solid(BRAND)}<a:latin typeface="${FONT}"/><a:cs typeface="${FONT}"/></a:rPr><a:t>${esc(ch.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>
<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}<c:spPr><a:noFill/></c:spPr></c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>
<c:spPr>${solid('FFFFFF')}<a:ln w="9525">${solid(LINE)}</a:ln></c:spPr>${text(1000)}
</c:chartSpace>`;
}

function drawingXml(charts: ChartSpec[], firstId: number) {
  const anchors = charts.map((ch, i) => `<xdr:twoCellAnchor editAs="oneCell">
<xdr:from><xdr:col>${ch.from[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ch.from[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
<xdr:to><xdr:col>${ch.to[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ch.to[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${firstId + i + 1}" name="Chart ${firstId + i}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${C}"><c:chart xmlns:c="${C}" xmlns:r="${R}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame>
<xdr:clientData/></xdr:twoCellAnchor>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="${A}">${anchors}</xdr:wsDr>`;
}

const rels = (items: { id: string; type: string; target: string }[]) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join('')}</Relationships>`;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// ───────── Workbook ─────────

export function buildXlsx(sheets: Sheet[], meta: { title: string; author?: string }) {
  const files: Record<string, Uint8Array> = {};
  const put = (path: string, xml: string) => { files[path] = strToU8(xml); };
  const overrides: string[] = [];
  let chartNo = 0;
  let drawingNo = 0;

  sheets.forEach((sheet, i) => {
    const n = i + 1;
    const charts = sheet.charts ?? [];
    put(`xl/worksheets/sheet${n}.xml`, sheetXml(sheet, charts.length > 0));
    overrides.push(`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    if (!charts.length) return;
    const d = ++drawingNo;
    put(`xl/worksheets/_rels/sheet${n}.xml.rels`, rels([{ id: 'rId1', type: `${REL}/drawing`, target: `../drawings/drawing${d}.xml` }]));
    put(`xl/drawings/drawing${d}.xml`, drawingXml(charts, chartNo + 1));
    overrides.push(`<Override PartName="/xl/drawings/drawing${d}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    const chartRels: { id: string; type: string; target: string }[] = [];
    charts.forEach((ch, k) => {
      const c = ++chartNo;
      put(`xl/charts/chart${c}.xml`, chartXml(ch));
      overrides.push(`<Override PartName="/xl/charts/chart${c}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
      chartRels.push({ id: `rId${k + 1}`, type: `${REL}/chart`, target: `../charts/chart${c}.xml` });
    });
    put(`xl/drawings/_rels/drawing${d}.xml.rels`, rels(chartRels));
  });

  const filterNames = sheets.map((s, i) => (s.autoFilter
    ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(s.name.replace(/'/g, "''"))}'!${s.autoFilter.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>`
    : '')).join('');
  put('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">
<bookViews><workbookView activeTab="0"/></bookViews>
<sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
${filterNames ? `<definedNames>${filterNames}</definedNames>` : ''}
<calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`);
  put('xl/_rels/workbook.xml.rels', rels([
    ...sheets.map((_, i) => ({ id: `rId${i + 1}`, type: `${REL}/worksheet`, target: `worksheets/sheet${i + 1}.xml` })),
    { id: `rId${sheets.length + 1}`, type: `${REL}/styles`, target: 'styles.xml' },
  ]));
  put('xl/styles.xml', stylesXml());
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  put('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${esc(meta.title)}</dc:title><dc:creator>${esc(meta.author ?? 'Balligh')}</dc:creator>
<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>
</cp:coreProperties>`);
  put('docProps/app.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Balligh</Application></Properties>`);
  put('_rels/.rels', rels([
    { id: 'rId1', type: `${REL}/officeDocument`, target: 'xl/workbook.xml' },
    { id: 'rId2', type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' },
    { id: 'rId3', type: `${REL}/extended-properties`, target: 'docProps/app.xml' },
  ]));
  put('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
${overrides.join('\n')}
</Types>`);
  return Buffer.from(zipSync(files, { level: 6 }));
}
