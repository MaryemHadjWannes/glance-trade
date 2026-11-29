// Test helper: a public channel page as served at https://t.me/s/<channel>.
/** Post time: a few minutes ago, later for higher ids (fixed to the minute, so tests can compare). */
export function postTime(id: number): string {
  const minute = Math.floor(Date.now() / 60_000) * 60_000
  return new Date(minute - (100 - id) * 60_000).toISOString()
}

/** Shape of https://t.me/s/<channel> (trimmed). */
export function previewHtml(title: string, posts: { id: number; text: string }[]): string {
  return `<html><head><meta property="og:title" content="${title}"></head><body>
${posts
  .map(
    p => `<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="news/${p.id}">
<div class="tgme_widget_message_text js-message_text" dir="auto">${p.text}</div>
<a class="tgme_widget_message_date" href="https://t.me/news/${p.id}"><time datetime="${postTime(p.id)}" class="time">now</time></a></div></div>`,
  )
  .join('\n')}
<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="news/99"><div class="tgme_widget_message_photo"></div></div></div>
</body></html>`
}
