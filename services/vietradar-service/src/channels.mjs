import { createHash } from 'node:crypto';
const identifier = (value) =>
  (typeof value === 'string' && /^[\w.-]{1,160}$/.test(value)) ||
  (Number.isSafeInteger(value) && value > 0);

function accepts(message, group, startedAt, zalo) {
  const chat = message?.chat;
  const date = Number(message?.date);
  return (
    (zalo ? chat?.chat_type === 'GROUP' : ['group', 'supergroup'].includes(chat?.type)) &&
    (typeof chat.id === 'string' || Number.isSafeInteger(chat.id)) &&
    String(chat.id) === group &&
    !message.sender_chat &&
    message.from?.is_bot === false &&
    identifier(message.from.id) &&
    identifier(message.message_id) &&
    typeof message.text === 'string' &&
    message.text.trim() &&
    message.text.length <= 500 &&
    Number.isSafeInteger(date) &&
    (date < 1e12 ? date * 1000 : date) >= startedAt
  );
}

function channel(name, env, fetchImpl) {
  const zalo = name === 'zalo';
  const prefix = 'VIETRADAR_' + name.toUpperCase();
  const token = env[prefix + '_TOKEN']?.trim();
  const group = env[prefix + '_GROUP_ID']?.trim();
  const validGroup = zalo ? /^[\w.-]{3,128}$/ : /^-[1-9]\d{0,15}$/;
  if (
    !token ||
    !/^\d+:[\w-]+$/.test(token) ||
    !group ||
    !validGroup.test(group) ||
    (!zalo && token === env.TELEGRAM_BOT_TOKEN?.trim())
  ) {
    throw new Error('Invalid ' + prefix + ' configuration');
  }

  const host = zalo ? 'bot-api.zaloplatforms.com' : 'api.telegram.org';
  async function call(method, body) {
    // Provider URLs include credentials. Never propagate network errors or provider text.
    try {
      const response = await fetchImpl(`https://${host}/bot${token}/${method}`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(method === 'getUpdates' ? 32000 : 8000),
      });
      const data = await response.json();
      if (zalo && method === 'getUpdates' && Number(data?.error_code) === 408) return null;
      if (response.ok && data?.ok === true && data.result && typeof data.result === 'object') {
        return data.result;
      }
    } catch {
      throw new Error(`${name} ${method} unavailable`);
    }
    throw new Error(`${name} ${method} rejected`);
  }

  let username;
  async function command(input) {
    const text = input.trim();
    if (zalo) return text.replace(/^@(?:bot\s*vietsage|vietsage|viet\s*radar)(?=$|[\s,:])[\s,:]*/i, '');
    const match = /^(?:\/(\w+)(?:@(\w+))?|@(\w+))(?=\s|$)/.exec(text);
    if (!match) return '';
    const target = match[2] ?? match[3];
    if (target) {
      username ??= (await call('getMe', {})).username;
      if (typeof username !== 'string' || target.toLowerCase() !== username.toLowerCase()) return '';
    }
    return ((match[1] ?? '') + text.slice(match[0].length)).trim();
  }

  return {
    name,
    // Never deliver another group's backlog when a token or target is changed.
    destination:
      name +
      ':' +
      createHash('sha256')
        .update(token.split(':')[0] + ':' + group)
        .digest('hex'),
    async poll({ offset = null, startedAt }) {
      if (!Number.isSafeInteger(startedAt) || startedAt <= 0) throw new Error('Invalid start time');
      if (!zalo && offset !== null && (!/^\d+$/.test(offset) || !Number.isSafeInteger(Number(offset)))) {
        throw new Error('Invalid telegram offset');
      }
      const result = await call(
        'getUpdates',
        zalo
          ? { timeout: '25' }
          : {
              timeout: 25,
              allowed_updates: ['message'],
              ...(offset === null ? {} : { offset: Number(offset) }),
            },
      );
      const updates = zalo ? (result ? [result] : []) : result;
      if (!Array.isArray(updates)) throw new Error('Invalid telegram updates');
      const events = [];
      for (const update of updates) {
        if (zalo) {
          if (update.event_name !== 'message.text.received') continue;
        } else {
          const id = update?.update_id;
          if (!Number.isSafeInteger(id) || id < 0 || id === Number.MAX_SAFE_INTEGER) {
            throw new Error('Invalid telegram update ID');
          }
          if (id < Number(offset)) continue;
          offset = String(id + 1);
        }
        const m = update.message;
        if (!accepts(m, group, startedAt, zalo)) continue;
        const text = await command(m.text);
        if (text) events.push({ id: String(m.message_id), sender: String(m.from.id), text });
      }
      return { events, offset: zalo ? null : offset };
    },
    async send(text) {
      if (typeof text !== 'string' || !text.trim() || text.length > (zalo ? 2000 : 4096)) {
        throw new Error('Invalid message length');
      }
      const result = await call('sendMessage', { chat_id: group, text });
      if (!identifier(result.message_id)) throw new Error(`${name} delivery unconfirmed`);
      return String(result.message_id);
    },
  };
}

export function createChannels(env = process.env, fetchImpl = fetch) {
  return ['zalo', 'telegram']
    .filter((name) => env[`VIETRADAR_${name.toUpperCase()}_ENABLED`] === 'true')
    .map((name) => channel(name, env, fetchImpl));
}
