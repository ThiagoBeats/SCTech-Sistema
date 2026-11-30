'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../js/cliente-sync-core.js');

const CASA = { cep: '80020310', rua: 'Rua XV', numero: '100', complemento: '', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR' };
const OBRA = { cep: '', rua: 'Rua da Obra', numero: '5', complemento: '', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR' };
const NOVA = { cep: '80250000', rua: 'Av. Nova', numero: '9', complemento: '', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR' };
const cli = (o) => Object.assign({ id: 1, nome: 'Maria Souza', tel: '(41) 99999-1111', email: 'm@x.com', cpf: '', end: 'Rua XV, 100, Centro' }, CASA, o);
const med = (o) => Object.assign({ id: 10, clienteId: 1, clienteNome: 'Maria Souza', clienteTel: '(41) 99999-1111', endereco: 'Rua XV, 100, Centro', status: 'Agendado' }, CASA, o);
const ped = (o) => Object.assign({ id: 20, clienteId: 1, clienteNome: 'Maria Souza', status: 'Pronto p/ Instalação' }, o);
const instDe = (p) => ({ inst_cep: p.cep, inst_rua: p.rua, inst_numero: p.numero, inst_complemento: p.complemento || '', inst_bairro: p.bairro, inst_cidade: p.cidade, inst_uf: p.uf });
const plano = (antes, depois, db) => S.planoDeSincronia({ clienteAntes: antes, clienteDepois: depois, db });
const deChave = (pl, chave, id) => pl.find(x => x.chave === chave && x.id === id);

test('nada mudou: plano vazio', () => {
    const c = cli();
    assert.deepStrictEqual(plano(c, Object.assign({}, c, { tel: '41999991111' }), { medicoes: [med()], pedidos: [ped()] }), []);
});

test('telefone novo vai para as medicoes ligadas (id) e nao para as de outro cliente', () => {
    const c = cli(), d = cli({ tel: '(41) 98888-2222' });
    const pl = plano(c, d, { medicoes: [med(), med({ id: 11, clienteId: 2, clienteNome: 'Outra' })], pedidos: [], contas_receber: [] });
    assert.deepStrictEqual(pl, [{ chave: 'sc_med', id: 10, set: { clienteTel: '(41) 98888-2222' } }]);
});

test('nome novo: medicoes, pedidos e contas a receber em aberto; pagas e canceladas ficam', () => {
    const c = cli(), d = cli({ nome: 'Maria Souza Lima' });
    const db = { medicoes: [med()], pedidos: [ped(), ped({ id: 21, clienteId: 7, clienteNome: 'Outro' })], contas_receber: [
        { id: 1, pedido_id: 20, cliente_nome: 'Maria Souza', status: 'Pendente' },
        { id: 2, pedido_id: 20, cliente_nome: 'Maria Souza', status: 'Pago' },
        { id: 3, cliente_id: 1, cliente_nome: 'Maria Souza', status: 'Cancelado' },
        { id: 4, cliente_id: 1, cliente_nome: 'Maria Souza', status: 'Pendente' },
        { id: 5, pedido_id: 21, cliente_nome: 'Outro', status: 'Pendente' }] };
    const pl = plano(c, d, db);
    assert.strictEqual(deChave(pl, 'sc_med', 10).set.clienteNome, 'Maria Souza Lima');
    assert.strictEqual(deChave(pl, 'sc_ped', 20).set.clienteNome, 'Maria Souza Lima');
    assert.strictEqual(deChave(pl, 'sc_ped', 21), undefined);
    assert.ok(deChave(pl, 'sc_cr', 1));
    assert.ok(deChave(pl, 'sc_cr', 4));
    assert.strictEqual(deChave(pl, 'sc_cr', 2), undefined);
    assert.strictEqual(deChave(pl, 'sc_cr', 3), undefined);
    assert.strictEqual(deChave(pl, 'sc_cr', 5), undefined);
});

test('endereco do cliente muda: medicao pendente com o endereco antigo muda; obra, realizada e cancelada nao', () => {
    const c = cli(), d = cli(NOVA);
    const db = { medicoes: [med(), med({ id: 11 }, OBRA), med(Object.assign({ id: 12, status: 'Realizado' })), med({ id: 13, status: 'Cancelado' }),
        med(Object.assign({ id: 14, status: 'A reagendar' }))], pedidos: [] };
    db.medicoes[1] = med(Object.assign({ id: 11 }, OBRA, { endereco: 'Rua da Obra, 5, Batel' }));
    const pl = plano(c, d, db);
    assert.strictEqual(deChave(pl, 'sc_med', 10).set.rua, 'Av. Nova');
    assert.strictEqual(deChave(pl, 'sc_med', 10).set.endereco, 'Av. Nova, 9, Batel');
    assert.strictEqual(deChave(pl, 'sc_med', 10).set.cep, '80250000');
    assert.strictEqual(deChave(pl, 'sc_med', 11), undefined);
    assert.strictEqual(deChave(pl, 'sc_med', 12), undefined);
    assert.strictEqual(deChave(pl, 'sc_med', 13), undefined);
    assert.ok(deChave(pl, 'sc_med', 14));
});

test('endereco: instalacao pendente com o endereco antigo muda; obra diferente, realizada e sem endereco proprio nao', () => {
    const c = cli(), d = cli(NOVA);
    const db = { medicoes: [], pedidos: [
        ped(Object.assign({ id: 30 }, instDe(CASA))),
        ped(Object.assign({ id: 31 }, instDe(OBRA))),
        ped(Object.assign({ id: 32, status: 'Instalado' }, instDe(CASA))),
        ped(Object.assign({ id: 33, status: 'Aguardando Financeiro' }, instDe(CASA))),
        ped(Object.assign({ id: 34 }, instDe({ rua: '', numero: '', cep: '', cidade: 'Curitiba' }))),
        ped({ id: 35, inst_endereco: 'Rua XV, 100, Centro', inst_cidade: 'Curitiba' })] };
    const pl = plano(c, d, db);
    assert.strictEqual(deChave(pl, 'sc_ped', 30).set.inst_rua, 'Av. Nova');
    assert.strictEqual(deChave(pl, 'sc_ped', 30).set.inst_endereco, 'Av. Nova, 9, Batel');
    assert.strictEqual(deChave(pl, 'sc_ped', 31), undefined);
    assert.strictEqual(deChave(pl, 'sc_ped', 32), undefined);
    assert.strictEqual(deChave(pl, 'sc_ped', 33), undefined);
    assert.strictEqual(deChave(pl, 'sc_ped', 34), undefined);
    assert.strictEqual(deChave(pl, 'sc_ped', 35).set.inst_cidade, 'Curitiba');
});

test('registro antigo so com nome: casa por nome E telefone antigos; ambiguo nao mexe', () => {
    const c = cli(), d = cli({ tel: '(41) 90000-0000' });
    const antigo = { id: 40, clienteNome: 'Maria Souza', clienteTel: '41999991111', status: 'Agendado' };
    const outroTel = { id: 41, clienteNome: 'Maria Souza', clienteTel: '41955555555', status: 'Agendado' };
    let pl = plano(c, d, { medicoes: [antigo, outroTel], pedidos: [], clientes: [c] });
    assert.strictEqual(pl.length, 1);
    assert.deepStrictEqual(pl[0], { chave: 'sc_med', id: 40, set: { clienteTel: '(41) 90000-0000', clienteId: 1 } });
    // outro cliente com o mesmo nome: ambiguo
    pl = plano(c, d, { medicoes: [antigo], pedidos: [], clientes: [c, cli({ id: 2, tel: '41955555555' })] });
    assert.deepStrictEqual(pl, []);
});

test('conta a receber so com nome (sem cliente_id nem pedido) nao e tocada', () => {
    const c = cli(), d = cli({ nome: 'Maria Lima' });
    const pl = plano(c, d, { medicoes: [], pedidos: [], contas_receber: [{ id: 9, cliente_nome: 'Maria Souza', status: 'Pendente' }] });
    assert.deepStrictEqual(pl, []);
});

test('mesmoEndereco: caixa, acento, uf/cep so quando os dois tem; vazio nunca bate', () => {
    assert.ok(S.mesmoEndereco(CASA, Object.assign({}, CASA, { rua: 'RUA XV', bairro: 'centro', cep: '' })));
    assert.ok(S.mesmoEndereco({ rua: 'Rua São José', cidade: 'Maringá' }, { rua: 'rua sao jose', cidade: 'MARINGA', uf: 'PR' }));
    assert.ok(!S.mesmoEndereco(CASA, OBRA));
    assert.ok(!S.mesmoEndereco(CASA, Object.assign({}, CASA, { uf: 'SP' })));
    assert.ok(!S.mesmoEndereco({ rua: '', cidade: 'X' }, { rua: '', cidade: 'X' }));
});

test('camposAlterados e rotulo', () => {
    const c = cli();
    assert.deepStrictEqual(S.camposAlterados(c, Object.assign({}, c, { tel: '41 99999-1111' })), []);
    assert.deepStrictEqual(S.camposAlterados(c, cli({ tel: '41 3000-0000', email: 'n@x.com' })), ['tel', 'email']);
    assert.deepStrictEqual(S.camposAlterados(c, cli(NOVA)), ['endereco']);
    assert.strictEqual(S.rotuloDosCampos(['tel']), 'Telefone alterado');
    assert.strictEqual(S.rotuloDosCampos(['tel', 'email', 'endereco']), 'Telefone, E-mail e Endereço alterados');
});

test('deAgendamento medicao: telefone editado vai ao cadastro e dele aos outros registros', () => {
    const c = cli(), antes = med(), depois = med({ clienteTel: '(41) 97777-3333' });
    const db = { clientes: [c], medicoes: [antes, med({ id: 11 })], pedidos: [ped()], contas_receber: [] };
    const r = S.deAgendamento({ origem: 'medicao', registroAntes: antes, registroDepois: depois, cliente: c, db });
    assert.deepStrictEqual(r.clienteSet, { tel: '(41) 97777-3333' });
    assert.deepStrictEqual(r.campos, ['tel']);
    assert.ok(deChave(r.propagar, 'sc_med', 11));
});

test('deAgendamento medicao: endereco so volta ao cliente se era o do cliente', () => {
    const c = cli();
    const mesmo = S.deAgendamento({ origem: 'medicao', registroAntes: med(), registroDepois: med(NOVA), cliente: c, db: { clientes: [c], medicoes: [], pedidos: [] } });
    assert.strictEqual(mesmo.clienteSet.rua, 'Av. Nova');
    assert.strictEqual(mesmo.clienteSet.end, 'Av. Nova, 9, Batel');
    assert.ok(mesmo.campos.includes('endereco'));
    const obraAntes = med(Object.assign({}, OBRA, { endereco: 'Rua da Obra, 5, Batel' }));
    const obra = S.deAgendamento({ origem: 'medicao', registroAntes: obraAntes, registroDepois: Object.assign({}, obraAntes, NOVA), cliente: c, db: { clientes: [c] } });
    assert.deepStrictEqual(obra.clienteSet, {});
    assert.deepStrictEqual(obra.propagar, []);
});

test('deAgendamento medicao: sem mudanca ou cadastro ja igual -> nada; documento de outro cliente nao entra', () => {
    const c = cli({ tel: '(41) 90000-0000' });
    const igual = S.deAgendamento({ origem: 'medicao', registroAntes: med(), registroDepois: med(), cliente: c, db: { clientes: [c] } });
    assert.deepStrictEqual(igual.clienteSet, {});
    const jaNovo = S.deAgendamento({ origem: 'medicao', registroAntes: med(), registroDepois: med({ clienteTel: '41 90000-0000' }), cliente: c, db: { clientes: [c] } });
    assert.deepStrictEqual(jaNovo.clienteSet, {});
    const outro = cli({ id: 2, nome: 'Zé', cpf: '111.444.777-35' });
    const cpf = S.deAgendamento({ origem: 'medicao', registroAntes: Object.assign(med(), { clienteCpf: '' }), registroDepois: Object.assign(med(), { clienteCpf: '11144477735' }), cliente: c, db: { clientes: [c, outro] } });
    assert.deepStrictEqual(cpf.clienteSet, {});
});

test('deAgendamento instalacao: sem endereco proprio seguia o do cliente; endereco novo volta ao cadastro', () => {
    const c = cli();
    const antes = ped(instDe({ rua: '', numero: '', cep: '', cidade: 'Curitiba' }));
    const depois = ped(instDe(NOVA));
    const r = S.deAgendamento({ origem: 'instalacao', registroAntes: antes, registroDepois: depois, cliente: c, db: { clientes: [c], pedidos: [], medicoes: [] } });
    assert.strictEqual(r.clienteSet.rua, 'Av. Nova');
    // endereco de obra: antes tinha endereco proprio diferente do cliente
    const obra = S.deAgendamento({ origem: 'instalacao', registroAntes: ped(instDe(OBRA)), registroDepois: ped(instDe(NOVA)), cliente: c, db: { clientes: [c] } });
    assert.deepStrictEqual(obra.clienteSet, {});
    // salvou sem mexer no endereco que seguia o cliente
    const igual = S.deAgendamento({ origem: 'instalacao', registroAntes: antes, registroDepois: ped(instDe(CASA)), cliente: c, db: { clientes: [c] } });
    assert.deepStrictEqual(igual.clienteSet, {});
});

test('deAgendamento pedido: nome editado no pedido vai ao cadastro, nao fica vazio', () => {
    const c = cli();
    const r = S.deAgendamento({ origem: 'pedido', registroAntes: ped(), registroDepois: ped({ clienteNome: 'Maria S. Lima' }), cliente: c, db: { clientes: [c], pedidos: [ped()] } });
    assert.deepStrictEqual(r.clienteSet, { nome: 'Maria S. Lima' });
    assert.ok(deChave(r.propagar, 'sc_ped', 20));
    const vazio = S.deAgendamento({ origem: 'pedido', registroAntes: ped(), registroDepois: ped({ clienteNome: '  ' }), cliente: c, db: { clientes: [c] } });
    assert.deepStrictEqual(vazio.clienteSet, {});
});

test('deAgendamento: campo esvaziado nunca apaga o cadastro; telefone novo sai formatado', () => {
    const c = cli();
    const vazio = S.deAgendamento({ origem: 'medicao', registroAntes: med(), registroDepois: med({ clienteTel: '' }), cliente: c, db: { clientes: [c] } });
    assert.deepStrictEqual(vazio.clienteSet, {});
    const novo = S.deAgendamento({ origem: 'medicao', registroAntes: med(), registroDepois: med({ clienteTel: '41977773333' }), cliente: c, db: { clientes: [c], medicoes: [med()] } });
    assert.strictEqual(novo.clienteSet.tel, '(41) 97777-3333');
    assert.strictEqual(novo.propagar[0].set.clienteTel, '(41) 97777-3333');
    assert.strictEqual(S.formatarTel('4130001234'), '(41) 3000-1234');
    assert.strictEqual(S.formatarTel('123'), '123');
});

test('deAgendamento semEndereco: o endereco da obra nao chega ao cadastro', () => {
    const c = cli();
    const r = S.deAgendamento({ origem: 'medicao', registroAntes: med(), registroDepois: med(NOVA), cliente: c, db: { clientes: [c], medicoes: [med()] }, semEndereco: true });
    assert.deepStrictEqual(r.clienteSet, {});
    assert.deepStrictEqual(r.propagar, []);
});

test('clienteDoRegistro: id direto; antigo so com nome exige nome sem homonimo E mesmo telefone', () => {
    const a = cli(), b = cli({ id: 2, tel: '(41) 90000-0000' });
    assert.strictEqual(S.clienteDoRegistro({ clienteId: 2, db: { clientes: [a, b] } }), b);
    assert.strictEqual(S.clienteDoRegistro({ nome: 'maria souza', tel: '41999991111', db: { clientes: [a] } }), a);
    assert.strictEqual(S.clienteDoRegistro({ nome: 'Maria Souza', tel: '41999991111', db: { clientes: [a, b] } }), null);   // homonimo
    assert.strictEqual(S.clienteDoRegistro({ nome: 'Maria Souza', tel: '41911111111', db: { clientes: [a] } }), null);      // outro telefone
});

test('deAgendamento: so completar a cidade que faltava marca soCidade (sem pergunta); outro endereco nao', () => {
    const c = { id: 1, nome: 'Ana', tel: '1', end: 'Rua X, 10' };
    const antes = { id: 5, clienteId: 1, clienteNome: 'Ana', clienteTel: '1', endereco: 'Rua X, 10' };
    const r = S.deAgendamento({ origem: 'medicao', registroAntes: antes, registroDepois: Object.assign({}, antes, { cidade: 'Pinhais' }), cliente: c, db: { clientes: [c] } });
    assert.strictEqual(r.soCidade, true);
    assert.strictEqual(r.clienteSet.cidade, 'Pinhais');
    const outro = S.deAgendamento({ origem: 'medicao', registroAntes: antes, registroDepois: Object.assign({}, antes, { rua: 'Rua Y', numero: '1', cidade: 'Pinhais' }), cliente: c, db: { clientes: [c] } });
    assert.strictEqual(outro.soCidade, false);
});
