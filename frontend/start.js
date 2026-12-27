// Opens the cookbook or admin panel and prompts the user to reconnect if the session expires.
import { account, connect, hosted } from './session.js'
import { t } from './i18n.js'

let locked = false
function lock() {
  if (locked) return
  locked = true
  const link = document.createElement('a')
  link.href = './'
  link.className = 'primary'
  link.textContent = t('Reopen Piece of Cake', 'Rouvrir Piece of Cake', 'Piece of Cake erneut öffnen')
  const message = document.createElement('p')
  message.textContent = t('Please reconnect to continue.', 'Reconnectez-vous pour continuer.', 'Bitte erneut verbinden.')
  const box = document.createElement('main')
  box.className = 'reconnect'
  box.append(message, link)
  document.title = 'Piece of Cake'
  document.body.replaceChildren(box)
  document.body.hidden = false
}

async function start() {
  if (hosted) await connect(lock)
  if (account.admin) {
    const { setupAdmin } = await import('./admin.js')
    if (!locked) setupAdmin()
  } else {
    document.querySelector('#admin-panel').remove()
    document.querySelector('#show-stats').remove()
    await import('./app.js')
  }
  document.body.hidden = false
}

start().catch(lock)
