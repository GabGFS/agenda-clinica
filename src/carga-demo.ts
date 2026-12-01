import type { CriarProfissionalDto } from './modules/profissionais/dto/profissional.dto';
import type { ProfissionaisService } from './modules/profissionais/profissionais.service';

const DIAS_UTEIS = [1, 2, 3, 4, 5];

/** Profissionais fictícios para demonstração. Só são carregados com SEED_DEMO=true. */
const PROFISSIONAIS_DE_DEMONSTRACAO: CriarProfissionalDto[] = [
  {
    nome: 'Helena Prado (demonstração)',
    especialidade: 'Psicologia',
    registroProfissional: 'DEMO-0001',
    duracaoConsultaMin: 50,
    horarios: DIAS_UTEIS.flatMap((diaSemana) => [
      { diaSemana, horaInicio: '08:00', horaFim: '12:10' },
      { diaSemana, horaInicio: '14:00', horaFim: '18:10' },
    ]),
  },
  {
    nome: 'Caio Mendes (demonstração)',
    especialidade: 'Clínica Geral',
    registroProfissional: 'DEMO-0002',
    duracaoConsultaMin: 30,
    horarios: [
      { diaSemana: 1, horaInicio: '09:00', horaFim: '12:00' },
      { diaSemana: 3, horaInicio: '09:00', horaFim: '12:00' },
      { diaSemana: 5, horaInicio: '09:00', horaFim: '12:00' },
      { diaSemana: 2, horaInicio: '13:00', horaFim: '17:00' },
      { diaSemana: 4, horaInicio: '13:00', horaFim: '17:00' },
    ],
  },
];

/** Idempotente: pode rodar a cada subida sem duplicar registros. */
export async function carregarDadosDeDemonstracao(profissionais: ProfissionaisService): Promise<void> {
  for (const profissional of PROFISSIONAIS_DE_DEMONSTRACAO) {
    await profissionais.criarSeNaoExistir(profissional);
  }
}
