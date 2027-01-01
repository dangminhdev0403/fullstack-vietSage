import { createHash } from 'node:crypto';
import {providerFetch} from './provider-transport.mjs';
import { menuKeyboard } from './menu.mjs';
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

function channel(name, env, fetchImpl, bridge = false) {
  const zalo = name === 'zalo';
  const prefix = 'VIETRADAR_' + name.toUpperCase();
  const token = env[prefix + '_TOKEN']?.trim();
  const group = (bridge ? env.RADAR_TELEGRAM_GROUP_ID : env[prefix + '_GROUP_ID'])?.trim();
  const validGroup = zalo ? /^[\w.-]{3,128}$/ : /^-[1-9]\d{0,15}$/;
  if (
    !token ||
    !/^\d+:[\w-]+$/.test(token) ||
    !group ||
    !validGroup.test(group) ||
    (!zalo && !bridge && token === env.TELEGRAM_BOT_TOKEN?.trim())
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
        signal: AbortSignal.timeout(method === 'getUpdates' ? 32000 : 20000),
      });
      const data = await response.json();
      if (zalo && method === 'getUpdates' && Number(data?.error_code) === 408) return null;
      if (response.ok && data?.ok === true &&
          (method === 'answerCallbackQuery' || (data.result && typeof data.result === 'object'))) {
        return data.result;
      }
      const error=new Error(`${name} ${method} rejected`);
      error.code='PROVIDER_'+(Number.isInteger(data?.error_code)?data.error_code:response.status);
      throw error;
    } catch (cause) {
      const error=new Error(`${name} ${method} unavailable`);
      error.code=/^PROVIDER_\d{3}$/.test(cause?.code||'')?cause.code:
        ['TimeoutError','AbortError'].includes(cause?.name)?'PROVIDER_TIMEOUT':'PROVIDER_NETWORK';
      throw error;
    }
  }

  let username;
  async function command(input) {
    const text = input.trim();
    if (zalo) {
      const command = text.replace(/^@(?:bot\s*vietsage|vietsage|viet\s*radar)(?=$|[\s,:])[\s,:]*/i, '').trim();
      return command || '/menu';
    }
    const match = /^(?:\/(\w+)(?:@(\w+))?|@(\w+))(?=\s|$)/.exec(text);
    if (!match) return '';
    const target = match[2] ?? match[3];
    if (target) {
      username ??= (await call('getMe', {})).username;
      if (typeof username !== 'string' || target.toLowerCase() !== username.toLowerCase()) return '';
    }
    if (!match[1] && match[3] && !text.slice(match[0].length).trim()) return '/menu';
    return ((match[1] ? '/' : '') + (match[1] ?? '') + text.slice(match[0].length)).trim();
  }

  async function decode(m, startedAt) {
    if (!accepts(m, group, startedAt, zalo)) return null;
    const text = await command(m.text);
    return text ? { id: String(m.message_id), sender: String(m.from.id), text } : null;
  }

  return {
    name,
    ...(bridge && {
      async receive(update) {
        if (!Number.isSafeInteger(update?.update_id) || update.update_id < 0) return null;
        return decode(update.message, Date.now() - 5 * 60_000);
      },
    }),
    // Never deliver another group's backlog when a token or target is changed.
    destination:
      name +
      ':' +
      createHash('sha256')
        .update(token.split(':')[0] + ':' + group)
        .digest('hex'),
    async poll({ offset = null, startedAt }) {
      if (bridge) throw new Error('Telegram is managed by the bridge');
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
              allowed_updates: ['message', 'callback_query'],
              ...(offset === null ? {} : { offset: Number(offset) }),
            },
      );
      const updates = zalo ? (result ? [result] : []) : result;
      if (!Array.isArray(updates)) throw new Error('Invalid telegram updates');
      const events = [];
      for (const update of updates) {
        if (zalo) {
          if (update.event_name !== 'message.text.received') continue;
        } else if (update?.callback_query) {
          const callback = update.callback_query;
          const event = await decode({
            message_id: callback.id,
            date: callback.message?.date,
            chat: callback.message?.chat,
            from: callback.from,
            text: callback.data,
          }, startedAt);
          if (event) events.push(event);
          await call('answerCallbackQuery', { callback_query_id: callback.id });
          continue;
        } else {
          const id = update?.update_id;
          if (!Number.isSafeInteger(id) || id < 0 || id === Number.MAX_SAFE_INTEGER) {
            throw new Error('Invalid telegram update ID');
          }
          if (id < Number(offset)) continue;
          offset = String(id + 1);
        }
        const event = await decode(update.message, startedAt);
        if (event) events.push(event);
      }
      return { events, offset: zalo ? null : offset };
    },
    async sendFile(data, filename, caption) {
      const method = zalo ? 'sendFile' : 'sendDocument';
      const body = new FormData();
      body.set('chat_id', group);
      body.set('caption', caption);
      body.set(zalo ? 'file' : 'document', new Blob([data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }), filename);
      try {
        const res = await fetchImpl('https://' + host + '/bot' + token + '/' + method, {
          method:'POST', body, redirect:'error', signal:AbortSignal.timeout(60000),
        });
        const json = await res.json();
        if (res.ok && json.ok === true && identifier(json.result?.message_id))
          return String(json.result.message_id);
        console.error('RADAR_FILE_REJECTED',name,res.status,Number(json.error_code));
      } catch { throw Error(name + ' upload unavailable'); }
      throw Error(name + ' file delivery unconfirmed');
    },
    async send(text, options = {}) {
      if (typeof text !== 'string' || !text.trim() || text.length > (zalo ? 2000 : 4096)) {
        throw new Error('Invalid message length');
      }
      const body = { chat_id: group, text };
      if (!zalo && options.menu) body.reply_markup = menuKeyboard;
      const result = await call('sendMessage', body);
      if (!identifier(result.message_id)) throw new Error(`${name} delivery unconfirmed`);
      return String(result.message_id);
    },
  };
}

export function createChannels(env = process.env, fetchImpl = providerFetch) {
  const channels = ['zalo', 'telegram']
    .filter((name) => env[`VIETRADAR_${name.toUpperCase()}_ENABLED`] === 'true')
    .map((name) => channel(name, env, fetchImpl));
  if (env.RADAR_BRIDGE_SECRET || env.RADAR_TELEGRAM_GROUP_ID) {
    if (env.VIETRADAR_TELEGRAM_ENABLED === 'true' ||
        !(env.RADAR_BRIDGE_SECRET?.trim().length >= 32) ||
        env.RADAR_BRIDGE_SECRET === env.RADAR_API_TOKEN ||
        env.RADAR_BRIDGE_SECRET === env.RADAR_ACTOR_SECRET)
      throw new Error('Invalid Telegram bridge configuration');
    channels.push(channel('telegram', env, fetchImpl, true));
  }
  return channels;
}
