import { ROOM_CODE_LENGTH } from '../shared/protocol.ts';

/** The table an invite link leads to (`?room=ABC234`), or null. */
export function invitedTo(search: string): string | null {
  const code = (new URLSearchParams(search).get('room') ?? '').trim().toUpperCase();
  return code.length === ROOM_CODE_LENGTH ? code : null;
}

/** The same address without this in it. */
export function withoutParam(search: string, name: string): string {
  const rest = new URLSearchParams(search);
  rest.delete(name);
  const text = rest.toString();
  return text ? `?${text}` : '';
}
/** The same address without the invite. */
export const withoutInvite = (search: string): string => withoutParam(search, 'room');
