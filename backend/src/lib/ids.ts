import { customAlphabet } from 'nanoid';

const generate = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 12);

export function newId(prefix: 'top' | 'scr' | 'sch' | 'tsk' | 'pub' | 'snp'): string {
  return `${prefix}_${generate()}`;
}
