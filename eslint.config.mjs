import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const MODULOS = ['identidade', 'profissionais', 'agendamentos', 'notificacoes', 'saude'];

/**
 * Fronteiras do monólito modular (ADR 0001): um módulo não importa código de outro módulo.
 * A ligação entre eles acontece só na raiz de composição (src/app.ts e src/worker.ts).
 * `excecoes` libera um contrato público específico, como os eventos do Agendamento.
 */
function fronteiraDoModulo(modulo, excecoes = []) {
  const outros = MODULOS.filter((nome) => nome !== modulo).map((nome) => `**/${nome}/**`);
  return {
    files: [`src/modules/${modulo}/**/*.ts`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [...outros, ...excecoes.map((caminho) => `!${caminho}`)],
              message: 'Um módulo não importa outro módulo diretamente. Declare uma porta e ligue em src/app.ts (ADR 0001).',
            },
          ],
        },
      ],
    },
  };
}

export default defineConfig(
  { ignores: ['dist/', 'node_modules/', 'coverage/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // Na aplicação, toda saída passa pelo logger estruturado.
      'no-console': 'error',
    },
  },
  fronteiraDoModulo('identidade'),
  fronteiraDoModulo('profissionais'),
  fronteiraDoModulo('agendamentos'),
  // Notificações consome a linguagem publicada do Agendamento: só o contrato de eventos é permitido.
  fronteiraDoModulo('notificacoes', ['**/agendamentos/eventos']),
  fronteiraDoModulo('saude'),
  {
    // O código compartilhado não conhece os módulos de negócio.
    files: ['src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/modules/**'], message: 'src/shared não depende de src/modules.' }] },
      ],
    },
  },
  {
    // Scripts de linha de comando rodam direto no Node e escrevem no terminal.
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', fetch: 'readonly' } },
    rules: { 'no-console': 'off' },
  },
);
