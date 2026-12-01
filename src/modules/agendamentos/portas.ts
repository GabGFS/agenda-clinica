import type { FaixaDeAtendimento } from './domain/grade';

/**
 * Portas do contexto de Agendamento para os contextos de que ele depende.
 * O módulo não importa nada dos outros módulos: recebe estas interfaces prontas, montadas
 * na raiz de composição (src/app.ts). É a camada anticorrupção entre os contextos.
 */

/** O que o Agendamento precisa saber de um profissional (contexto de Cadastro). */
export interface AgendaDoProfissional {
  id: string;
  nome: string;
  ativo: boolean;
  duracaoConsultaMin: number;
  horarios: FaixaDeAtendimento[];
}

export interface ConsultaDeProfissionais {
  buscarAgenda(profissionalId: string): Promise<AgendaDoProfissional | null>;
}

/** O que o Agendamento precisa saber de um paciente (contexto de Identidade e Acesso). */
export interface ConsultaDePacientes {
  /** Verdadeiro se o id existe e pertence a um usuário com papel PACIENTE. */
  ehPaciente(usuarioId: string): Promise<boolean>;
}
