const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const dateTimeFmt = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

export function formatDate(value) {
  if (!value) return '·'
  return dateFmt.format(new Date(value))
}

export function formatDateTime(value) {
  if (!value) return '·'
  return dateTimeFmt.format(new Date(value))
}
