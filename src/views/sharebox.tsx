// Share a customer link: WhatsApp to the customer's number, the phone's share sheet (any app), or copy the link.
import { raw } from 'hono/html';
import { t } from '../i18n';

export function ShareBox({ url, text, wa, title, email }: { url: string; text: string; wa: string | null; title: string; email?: string | null }) {
  const msg = `${text}\n${url}`;
  return (
    <div class="card space-y-2 p-4" x-data={`{copied:false,can:!!navigator.share}`}>
      <div class="font-semibold">{t('Send to the customer')} · ഉപഭോക്താവിന് അയക്കുക</div>
      <div class="grid gap-2 sm:grid-cols-4">
        <a href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener" class="btn w-full !bg-[#25D366] text-white"><i data-lucide="message-circle"></i>WhatsApp</a>
        <button type="button" x-show="can" class="btn btn-g w-full" {...{ '@click': `navigator.share({title:${JSON.stringify(title)},text:${JSON.stringify(text)},url:${JSON.stringify(url)}}).catch(()=>{})` }}><i data-lucide="share-2"></i>{t('Share…')}</button>
        <button type="button" class="btn btn-g w-full" {...{ '@click': `navigator.clipboard.writeText(${JSON.stringify(msg)}).then(()=>{copied=true;setTimeout(()=>copied=false,2000)})` }}><i data-lucide="link"></i><span x-text={`copied?${JSON.stringify(t('Copied'))}:${JSON.stringify(t('Copy link'))}`}>{t('Copy link')}</span></button>
        <a href={`mailto:${email ? encodeURIComponent(email) : ''}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(msg)}`} class="btn btn-g w-full"><i data-lucide="mail"></i>{t('Email')}</a>
      </div>
      <p class="text-xs text-slate-500">{wa ? t('WhatsApp opens with the message ready for the customer\'s number.') : t('No valid customer phone — WhatsApp opens so you can pick the chat.')} {t('"Share…" opens your phone\'s share list (Gmail, SMS, Telegram…).')}</p>
      {raw('')}
    </div>
  );
}
