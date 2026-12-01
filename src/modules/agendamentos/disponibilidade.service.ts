import type { CacheService, ResultadoCache } from '../../shared/cache/cache.service';
import { chavesCache } from '../../shared/cache/chaves';
import { NaoEncontrado } from '../../shared/errors/app-error';
import type { AgendamentosRepository } from './agendamentos.repository';
import { exigirDataNaJanela, gerarPeriodosDoDia, limitesDoDia } from './domain/grade';
import type { DisponibilidadeResponseDto } from './dto/agendamento.dto';
import type { ConsultaDeProfissionais } from './portas';

export interface DependenciasDisponibilidade {
  profissionais: ConsultaDeProfissionais;
  repositorio: AgendamentosRepository;
  cache: CacheService;
  ttlSegundos: number;
  fuso: string;
  relogio: () => Date;
}

/**
 * Horários livres de um profissional em um dia.
 *
 * É a consulta mais frequente do sistema (o paciente consulta vários dias antes de escolher)
 * e a mais cara (cruza a grade com os agendamentos), por isso usa cache-aside. O TTL é curto
 * e a chave é invalidada sempre que um agendamento daquele profissional naquele dia muda.
 */
export class DisponibilidadeService {
  constructor(private readonly deps: DependenciasDisponibilidade) {}

  async consultar(profissionalId: string, data: string): Promise<ResultadoCache<DisponibilidadeResponseDto>> {
    exigirDataNaJanela(data, this.deps.relogio(), this.deps.fuso);

    const resultado = await this.deps.cache.obterOuCarregar(
      chavesCache.disponibilidade(profissionalId, data),
      this.deps.ttlSegundos,
      'disponibilidade',
      () => this.calcular(profissionalId, data),
    );

    // O cache guarda os horários livres do dia inteiro. Os que já passaram saem na leitura,
    // assim o valor guardado não fica errado só porque o relógio andou.
    const agora = this.deps.relogio().getTime();
    const horariosLivres = resultado.valor.horariosLivres.filter((horario) => Date.parse(horario.inicio) > agora);
    return { origem: resultado.origem, valor: { ...resultado.valor, horariosLivres } };
  }

  private async calcular(profissionalId: string, data: string): Promise<DisponibilidadeResponseDto> {
    const profissional = await this.deps.profissionais.buscarAgenda(profissionalId);
    if (!profissional || !profissional.ativo) throw new NaoEncontrado('Profissional não encontrado.');

    const dia = limitesDoDia(data, this.deps.fuso);
    const ocupados = await this.deps.repositorio.periodosOcupados(profissionalId, dia.inicio, dia.fim);
    const livres = gerarPeriodosDoDia(data, profissional.horarios, profissional.duracaoConsultaMin, this.deps.fuso).filter(
      (periodo) => !ocupados.some((ocupado) => ocupado.sobrepoe(periodo)),
    );

    return {
      profissionalId,
      data,
      fusoHorario: this.deps.fuso,
      duracaoConsultaMin: profissional.duracaoConsultaMin,
      horariosLivres: livres.map((periodo) => ({
        inicio: periodo.inicio.toISOString(),
        fim: periodo.fim.toISOString(),
      })),
    };
  }
}
