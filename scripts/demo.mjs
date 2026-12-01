#!/usr/bin/env node
// Roteiro de demonstração: exercita cache-aside (MISS, HIT, invalidação) e os eventos Pub/Sub.
// Uso: node scripts/demo.mjs [URL_BASE]        (padrão: http://localhost:8080, o Nginx do docker compose)
// Só usa o fetch nativo do Node 22: não precisa de npm install.

const BASE = (process.argv[2] ?? process.env.DEMO_URL ?? 'http://localhost:8080').replace(/\/$/, '');
const API = `${BASE}/api/v1`;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@agendaclinica.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Admin@12345';

let passo = 0;
const requestIds = [];

async function chamar(metodo, caminho, { token, corpo } = {}) {
  const resposta = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: {
      ...(corpo ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await resposta.text();
  return {
    status: resposta.status,
    cache: resposta.headers.get('x-cache'),
    requestId: resposta.headers.get('x-request-id'),
    dados: texto ? JSON.parse(texto) : null,
  };
}

function mostrar(titulo, resposta, esperado, detalhe = '') {
  passo += 1;
  const ok = resposta.status === esperado.status && (esperado.cache === undefined || resposta.cache === esperado.cache);
  const cache = resposta.cache ? ` | X-Cache: ${resposta.cache}` : '';
  console.log(`${String(passo).padStart(2, '0')}. ${ok ? 'OK   ' : 'FALHA'} ${titulo}`);
  console.log(`      HTTP ${resposta.status}${cache} | X-Request-Id: ${resposta.requestId}${detalhe ? ` | ${detalhe}` : ''}`);
  if (!ok) {
    console.log(`      esperado: HTTP ${esperado.status}${esperado.cache ? ` e X-Cache ${esperado.cache}` : ''}`);
    console.log(`      resposta: ${JSON.stringify(resposta.dados)}`);
    process.exitCode = 1;
  }
  return resposta;
}

const amanhaMais = (dias) => new Date(Date.now() + (dias + 1) * 86_400_000).toISOString().slice(0, 10);

async function primeiroDiaComHorarios(profissionalId, minimo) {
  for (let dias = 0; dias < 14; dias += 1) {
    const data = amanhaMais(dias);
    const resposta = await chamar('GET', `/profissionais/${profissionalId}/disponibilidade?data=${data}`);
    if (resposta.status === 200 && resposta.dados.horariosLivres.length >= minimo) return data;
  }
  throw new Error('Nenhum dia com horários livres nos próximos 14 dias.');
}

async function principal() {
  console.log(`Agenda Clínica: demonstração contra ${BASE}\n`);

  const saude = await chamar('GET', '/health/ready');
  mostrar('Health check (readiness)', saude, { status: 200 }, `status: ${saude.dados?.status}`);

  console.log('\n--- Cache-aside na lista de profissionais ---');
  const admin = await chamar('POST', '/auth/login', { corpo: { email: ADMIN_EMAIL, senha: ADMIN_PASSWORD } });
  mostrar('Login do administrador', admin, { status: 200 });
  const tokenAdmin = admin.dados.token;

  // Garante um ponto de partida conhecido: uma atualização invalida o cache da lista.
  const lista0 = await chamar('GET', '/profissionais');
  const profissional = lista0.dados[0];
  if (!profissional) throw new Error('Nenhum profissional cadastrado. Suba a API com SEED_DEMO=true.');
  await chamar('PATCH', `/profissionais/${profissional.id}`, { token: tokenAdmin, corpo: { nome: profissional.nome } });

  mostrar('1a leitura da lista: vai ao banco e grava no cache', await chamar('GET', '/profissionais'), { status: 200, cache: 'MISS' });
  mostrar('2a leitura da lista: servida pelo Redis', await chamar('GET', '/profissionais'), { status: 200, cache: 'HIT' });
  mostrar(
    'Update do profissional: invalida o cache',
    await chamar('PATCH', `/profissionais/${profissional.id}`, { token: tokenAdmin, corpo: { nome: profissional.nome } }),
    { status: 200 },
  );
  mostrar('Leitura depois do update: MISS de novo', await chamar('GET', '/profissionais'), { status: 200, cache: 'MISS' });

  console.log('\n--- Cache-aside na disponibilidade + eventos Pub/Sub ---');
  const sufixo = Date.now();
  const cadastro = { nome: 'Paciente de Demonstração', email: `paciente.demo.${sufixo}@exemplo.com`, senha: 'SenhaDemo@123' };
  mostrar('Cadastro do paciente', await chamar('POST', '/auth/registrar', { corpo: cadastro }), { status: 201 });
  const paciente = await chamar('POST', '/auth/login', { corpo: { email: cadastro.email, senha: cadastro.senha } });
  mostrar('Login do paciente', paciente, { status: 200 });
  const tokenPaciente = paciente.dados.token;

  const data = await primeiroDiaComHorarios(profissional.id, 2);
  const rotaDisponibilidade = `/profissionais/${profissional.id}/disponibilidade?data=${data}`;
  // Invalida o que o passo anterior possa ter deixado em cache para este dia.
  await chamar('PATCH', `/profissionais/${profissional.id}`, { token: tokenAdmin, corpo: { nome: profissional.nome } });

  const disp1 = mostrar(`Disponibilidade em ${data}: 1a leitura`, await chamar('GET', rotaDisponibilidade), { status: 200, cache: 'MISS' });
  mostrar('Disponibilidade: 2a leitura', await chamar('GET', rotaDisponibilidade), { status: 200, cache: 'HIT' });
  const [horarioA, horarioB] = disp1.dados.horariosLivres;

  const criado = await chamar('POST', '/agendamentos', {
    token: tokenPaciente,
    corpo: { profissionalId: profissional.id, inicio: horarioA.inicio, observacao: 'Agendamento criado pelo roteiro de demonstração.' },
  });
  mostrar('Paciente agenda o 1o horário livre (publica agendamento.criado)', criado, { status: 201 }, `status: ${criado.dados?.status}`);
  requestIds.push(['agendamento.criado', criado.requestId]);
  const agendamentoId = criado.dados.id;

  const disp2 = await chamar('GET', rotaDisponibilidade);
  const sumiu = !disp2.dados.horariosLivres.some((horario) => horario.inicio === horarioA.inicio);
  mostrar('Disponibilidade depois de agendar: cache invalidado', disp2, { status: 200, cache: 'MISS' }, `horário agendado saiu da lista: ${sumiu ? 'sim' : 'NÃO'}`);

  mostrar(
    'Mesmo horário de novo: recusado',
    await chamar('POST', '/agendamentos', { token: tokenPaciente, corpo: { profissionalId: profissional.id, inicio: horarioA.inicio } }),
    { status: 409 },
  );

  const confirmado = await chamar('PATCH', `/agendamentos/${agendamentoId}/confirmar`, { token: tokenAdmin });
  mostrar('Clínica confirma (publica agendamento.confirmado)', confirmado, { status: 200 }, `status: ${confirmado.dados?.status}`);
  requestIds.push(['agendamento.confirmado', confirmado.requestId]);

  const remarcado = await chamar('PATCH', `/agendamentos/${agendamentoId}/remarcar`, { token: tokenPaciente, corpo: { inicio: horarioB.inicio } });
  mostrar('Paciente remarca (publica agendamento.remarcado)', remarcado, { status: 200 }, `status: ${remarcado.dados?.status}`);
  requestIds.push(['agendamento.remarcado', remarcado.requestId]);

  const cancelado = await chamar('PATCH', `/agendamentos/${agendamentoId}/cancelar`, { token: tokenPaciente, corpo: { motivo: 'Fim da demonstração' } });
  mostrar('Paciente cancela (publica agendamento.cancelado)', cancelado, { status: 200 }, `status: ${cancelado.dados?.status}`);
  requestIds.push(['agendamento.cancelado', cancelado.requestId]);

  const disp3 = await chamar('GET', rotaDisponibilidade);
  const voltou = disp3.dados.horariosLivres.some((horario) => horario.inicio === horarioB.inicio);
  mostrar('Disponibilidade depois de cancelar: cache invalidado', disp3, { status: 200, cache: 'MISS' }, `horário cancelado voltou à lista: ${voltou ? 'sim' : 'NÃO'}`);

  console.log('\n--- Tratamento de erros ---');
  mostrar('Entrada inválida vira 400 com os campos errados', await chamar('POST', '/auth/registrar', { corpo: { nome: 'A', email: 'x', senha: '1' } }), { status: 400 });
  mostrar('Rota protegida sem token vira 401', await chamar('GET', '/agendamentos'), { status: 401 });
  mostrar('Paciente em rota de administrador vira 403', await chamar('PATCH', `/agendamentos/${agendamentoId}/confirmar`, { token: tokenPaciente }), { status: 403 });

  console.log('\nPara ver cada evento circular entre a API e o worker, procure o requestId nos logs:');
  for (const [tipo, id] of requestIds) {
    console.log(`  ${tipo.padEnd(24)} docker compose logs api worker | grep ${id}`);
  }
  console.log(process.exitCode ? '\nResultado: houve falhas.' : '\nResultado: todos os passos conferem.');
}

principal().catch((erro) => {
  console.error(`\nErro ao executar a demonstração: ${erro.message}`);
  console.error('Confira se a aplicação está no ar (docker compose ps) e a URL base.');
  process.exit(1);
});
