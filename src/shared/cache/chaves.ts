/**
 * Chaves do cache em um só lugar. O prefixo traz a versão do formato (`v1`): se a estrutura
 * de um valor mudar, basta subir a versão para as chaves antigas expirarem sozinhas.
 */
const PREFIXO = 'agenda:v1';

export const chavesCache = {
  listaProfissionais: `${PREFIXO}:profissionais:lista`,
  profissional: (id: string) => `${PREFIXO}:profissionais:item:${id}`,
  disponibilidade: (profissionalId: string, data: string) => `${PREFIXO}:disponibilidade:${profissionalId}:${data}`,
  padraoDisponibilidadeDoProfissional: (profissionalId: string) => `${PREFIXO}:disponibilidade:${profissionalId}:*`,
};
