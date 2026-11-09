import { contactSchema, type ContactInput } from '@balligh/shared';
import { useMutation } from '@tanstack/react-query';
import { Building2, Mail, MessageSquare } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Button, TextArea, TextField } from '../../components/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { post } from '../../lib/api';
import { t, tr } from '../../i18n';

const empty: ContactInput = { name: '', email: '', subject: '', body: '' };

export function ContactPage() {
  const [form, setForm] = useState(empty);
  const errors = useFormErrors();
  const send = useMutation({
    mutationFn: (input: ContactInput) => post('/public/contact', input),
    onSuccess: () => setForm(empty),
    onError: errors.fromApi,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(contactSchema, form)) send.mutate(form);
  }
  const bind = (k: keyof ContactInput) => ({
    value: form[k], error: errors.fields[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }),
  });

  return (
    <section className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_1.4fr]">
      <div className="space-y-6">
        <div>
          <h1 className="text-4xl font-bold">{t('contact.title')}</h1>
          <p className="mt-3 text-lg text-ink-2">{t('contact.subtitle')}</p>
        </div>
        {[
          { Icon: Building2, title: tr('انضمام منظمة'), text: tr('أخبرنا باسم المنظمة ونوعها والمناطق التي تعمل فيها.') },
          { Icon: MessageSquare, title: tr('اقتراح أو ملاحظة'), text: tr('كل ملاحظة تساعدنا على تحسين المنصة.') },
          { Icon: Mail, title: tr('استفسار عن بياناتك'), text: tr('اسأل عن بياناتك أو اطلب نسخة منها أو حذفها.') },
        ].map(({ Icon, title, text }) => (
          <div key={title} className="flex gap-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
              <Icon className="size-5" />
            </span>
            <div>
              <h2 className="font-semibold">{title}</h2>
              <p className="text-ink-2">{text}</p>
            </div>
          </div>
        ))}
      </div>

      <form onSubmit={submit} noValidate className="space-y-4 rounded-card border border-line bg-surface p-6 shadow-sm sm:p-8">
        {send.isSuccess && <Alert tone="success">{t('contact.sent')}</Alert>}
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t('contact.name')} autoComplete="name" {...bind('name')} />
          <TextField label={t('contact.email')} type="email" autoComplete="email" dir="ltr" {...bind('email')} />
        </div>
        <TextField label={t('contact.subject')} {...bind('subject')} />
        <TextArea label={t('contact.body')} rows={6} {...bind('body')} />
        <Button type="submit" loading={send.isPending} block>{send.isPending ? t('common.sending') : t('common.send')}</Button>
      </form>
    </section>
  );
}
