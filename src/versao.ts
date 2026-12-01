import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Versão do software (SemVer), lida do package.json. Aparece no /health e nos logs de subida. */
export function lerVersao(): string {
  try {
    const pacote = JSON.parse(readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as { version?: string };
    return pacote.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}
