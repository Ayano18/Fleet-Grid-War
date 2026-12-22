// Message text and names go in through textContent only, never as HTML.
import * as sound from './sound.js';

const MAX_MESSAGES = 100;
const $ = (id) => document.getElementById(id);

export function createChat({ send }) {
  let muted = false;
  let unread = 0;
  let conversation = null;
  let myId = null;
  const log = $('chat-log');
  const isOpen = () => !$('chat-panel').hidden;

  function updateToggle() {
    $('chat-toggle').textContent = unread && !isOpen() ? `Chat (${unread})` : 'Chat';
    $('chat-toggle').classList.toggle('unread', unread > 0 && !isOpen());
    $('chat-toggle').setAttribute('aria-expanded', String(isOpen()));
  }

  function setOpen(open) {
    $('chat-panel').hidden = !open;
    if (open) {
      unread = 0;
      log.scrollTop = log.scrollHeight;
      $('chat-input').focus();
    }
    updateToggle();
  }

  function setMuted(value) {
    muted = value;
    $('chat-mute').textContent = muted ? 'Unmute' : 'Mute';
    $('chat-mute').setAttribute('aria-pressed', String(muted));
    $('chat-title').textContent = muted ? 'Chat (opponent muted)' : 'Chat';
  }

  function showError(text) {
    $('chat-error').textContent = text;
  }

  $('chat-toggle').addEventListener('click', () => setOpen(!isOpen()));
  $('chat-mute').addEventListener('click', () => setMuted(!muted));
  $('chat-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = $('chat-input');
    const text = input.value.trim();
    if (!text) return;
    if (!(await send(text)).ok) return; // the reason arrives through showError
    showError('');
    input.value = '';
  });

  return {
    showError,

    /** Shows chat only while there is a person to talk to. */
    sync(state) {
      const available = Boolean(state?.enemy && !state.enemy.isBot);
      $('chat-toggle').hidden = !available;
      if (!available) {
        $('chat-panel').hidden = true;
        updateToggle();
        return;
      }
      myId = state.youId;
      if (conversation !== state.enemy.id) { // someone new: start clean
        conversation = state.enemy.id;
        log.replaceChildren();
        showError('');
        unread = 0;
        setMuted(false);
        updateToggle();
      }
      for (const el of $('chat-form').elements) el.disabled = state.enemy.left;
    },

    receive({ senderId, senderName, text, timestamp }) {
      const mine = senderId === myId;
      if (muted && !mine) return;
      const item = document.createElement('li');
      item.className = mine ? 'mine' : 'theirs';
      const meta = document.createElement('span');
      meta.className = 'chat-meta';
      const time = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      meta.textContent = `${mine ? 'You' : senderName} ${time}`;
      const body = document.createElement('p');
      body.textContent = text;
      item.append(meta, body);
      log.append(item);
      while (log.childElementCount > MAX_MESSAGES) log.firstElementChild.remove();
      log.scrollTop = log.scrollHeight;
      if (!mine) {
        sound.play('chat');
        if (!isOpen()) unread += 1;
        updateToggle();
      }
    },
  };
}
