import { t } from '../../i18n/index.ts';
import { html, markup } from '../html.ts';

export type TextPromptOptions = {
  title: string;
  value?: string;
  /** Lets the caller close only its own prompt. */
  owner?: string;
};

let active: { owner?: string; finish: (value: string | null) => void } | null = null;

const FOCUS_KEYS = ['data-action', 'data-permission', 'data-conversation-id'];

function restoreFocus(opener: HTMLElement | null): void {
  if (!opener) return;
  if (opener.isConnected) {
    opener.focus();
    return;
  }
  // A re-render replaced the opener while the prompt was open.
  const replacement = opener.id
    ? document.getElementById(opener.id)
    : [...document.querySelectorAll<HTMLElement>('[data-action]')].find((el) =>
      opener.hasAttribute('data-action') && FOCUS_KEYS.every((key) => el.getAttribute(key) === opener.getAttribute(key)));
  replacement?.focus();
}

export function isTextPromptOpen(): boolean {
  return active !== null;
}

export function cancelTextPrompt(owner?: string): void {
  if (active && (owner === undefined || active.owner === owner)) active.finish(null);
}

/** In-app replacement for window.prompt(), which Electron does not implement. */
export function textPrompt(options: TextPromptOptions): Promise<string | null> {
  if (active) return Promise.resolve(null);
  const opener = document.activeElement as HTMLElement | null;
  const dialog = document.createElement('dialog');
  dialog.id = 'text-prompt';
  dialog.className = 'modal-content text-prompt';
  dialog.setAttribute('aria-labelledby', 'text-prompt-title');
  dialog.innerHTML = markup(html`
    <form>
      <div class="modal-header">
        <label class="modal-title" id="text-prompt-title" for="text-prompt-input">${options.title}</label>
      </div>
      <input class="form-input" id="text-prompt-input" type="text" autocomplete="off" value="${options.value ?? ''}" />
      <div class="text-prompt-actions">
        <button class="btn btn-secondary" type="button" data-prompt="cancel">${t('cancel')}</button>
        <button class="btn btn-primary" type="submit" data-prompt="save">${t('promptSave')}</button>
      </div>
    </form>
  `);
  const input = dialog.querySelector('input')!;

  return new Promise((resolve) => {
    const finish = (value: string | null) => {
      if (active?.finish !== finish) return;
      active = null;
      if (typeof dialog.close === 'function') dialog.close();
      dialog.remove();
      restoreFocus(opener);
      resolve(value);
    };
    active = { owner: options.owner, finish };
    dialog.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault();
      finish(input.value);
    });
    dialog.querySelector('[data-prompt="cancel"]')!.addEventListener('click', () => finish(null));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(null);
    });
    dialog.addEventListener('close', () => finish(null));
    document.body.appendChild(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    input.focus();
    input.select();
  });
}
