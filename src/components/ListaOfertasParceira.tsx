'use client';

// Lista de Ofertas da Parceira de Vendas: cruza as ofertas do catálogo que ainda
// estão valendo (public/ofertas-natal.json) com o que cada cliente já comprou,
// e mostra uma pessoa por linha com a oferta que combina e o botão Chamar.
// Só leitura: não grava nada novo no banco além do registro de contato que o
// botão Chamar já faz nas outras listas.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Gift, MessageCircle } from 'lucide-react';
import { normalizeText, splitProdutos } from '@/lib/produtos';
import { OfertaCatalogo, encerrada, hojeSP, mensagemOferta } from '@/components/OfertasCatalogo';

export interface ClienteLista {
  id: string;
  nome: string;
  telefone: string;
  produto: string | null;
  status: string;
  ultimo_contato: string | null;
  diasParaTermino: number | null;
  isVip: boolean;
}

interface Props {
  clientes: ClienteLista[];
  catalogoUrl: string;
  waLink: (telefone: string, texto: string) => string;
  registrarContato: (clienteId: string, assunto: string) => void;
  onTotal?: (n: number) => void;
}

// Tipos de produto: o que o cliente costuma digitar (lado esquerdo) e como o
// catálogo chama o mesmo tipo de produto (lado direito).
const TIPOS: { cliente: string[]; catalogo: string[] }[] = [
  { cliente: ['geladeira', 'refrigerador'], catalogo: ['refrigerador', 'geladeira'] },
  { cliente: ['freezer'], catalogo: ['freezer'] },
  { cliente: ['maquina de lavar', 'lavadora', 'lava e seca', 'lava&seca', 'tanquinho', 'secadora de roupa', 'centrifuga'], catalogo: ['lavadora', 'lava&seca', 'lava e seca', 'centrifuga'] },
  { cliente: ['fogao', 'cooktop'], catalogo: ['fogao', 'cooktop'] },
  { cliente: ['micro-ondas', 'microondas', 'micro ondas'], catalogo: ['micro-ondas'] },
  { cliente: ['forno'], catalogo: ['forno'] },
  { cliente: ['lava-loucas', 'lava loucas', 'lava-louca'], catalogo: ['lava-loucas'] },
  { cliente: ['sofa', 'estofado', 'bicama'], catalogo: ['estofado', 'sofa'] },
  { cliente: ['cama', 'colchao', 'box', 'beliche', 'cabeceira'], catalogo: ['colchao', 'box', 'cama', 'beliche', 'cabeceira box'] },
  { cliente: ['guarda-roupa', 'guarda roupa', 'guardaroupa', 'roupeiro'], catalogo: ['roupeiro', 'guarda-roupa'] },
  { cliente: ['comoda', 'sapateira', 'penteadeira'], catalogo: ['comoda', 'sapateira', 'penteadeira'] },
  { cliente: ['rack', 'painel', 'estante'], catalogo: ['rack', 'estante'] },
  { cliente: ['cozinha', 'armario', 'balcao'], catalogo: ['cozinha zini', 'cozinha line', 'balcao', 'kit cozinha'] },
  { cliente: ['mesa'], catalogo: ['mesa copa', 'mesa de'] },
  { cliente: ['cadeira'], catalogo: ['cadeira'] },
  { cliente: ['escrivaninha'], catalogo: ['escrivaninha'] },
  { cliente: ['ar-condicionado', 'ar condicionado', 'split', 'climatizador', 'ventilador'], catalogo: ['condicionador de ar', 'climatizador', 'ventilador'] },
  { cliente: ['purificador', 'bebedouro'], catalogo: ['purificador', 'bebedouro'] },
  { cliente: ['fritadeira', 'air fryer', 'airfryer'], catalogo: ['air fryer', 'fritadeira'] },
  { cliente: ['celular', 'smartphone', 'iphone', 'galaxy', 'moto g', 'motorola'], catalogo: ['smartphone', 'celular'] },
  { cliente: ['smart tv', 'televisao', 'tv'], catalogo: ['smart tv', 'televisor'] },
  { cliente: ['caixa de som', 'caixa acustica', 'som', 'home theater'], catalogo: ['caixa acustica', 'caixa speaker', 'home theater'] },
  { cliente: ['bicicleta', 'bike'], catalogo: ['bicicleta'] },
  { cliente: ['aspirador'], catalogo: ['aspirador'] },
  { cliente: ['notebook'], catalogo: ['notebook'] },
];

// a palavra tem que começar uma palavra do texto ("cama" não pega "bicama");
// palavras curtas têm que ser a palavra inteira ("cama" não pega "camarim")
function contemPalavra(texto: string, palavra: string) {
  const p = palavra.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fim = palavra.trim().length <= 4 ? '([^a-z]|$)' : '';
  return new RegExp(`(^|[^a-z])${p}${fim}`).test(texto);
}

function valorAvista(o: OfertaCatalogo) {
  const n = parseFloat(o.avista.replace(/[^\d,]/g, '').replace(',', '.'));
  return isNaN(n) ? Infinity : n;
}

// ofertas que combinam com o que o cliente comprou: mesmo tipo de produto,
// ou o nome de um aparecendo no outro (como na tela Ofertas)
function ofertasDoCliente(produto: string | null, ofertas: OfertaCatalogo[]): OfertaCatalogo[] {
  const itens = splitProdutos(produto).map(normalizeText);
  if (itens.length === 0) return [];
  const tipos = TIPOS.filter(t => itens.some(item => t.cliente.some(p => contemPalavra(item, p))));
  return ofertas
    .filter(o => {
      const nome = normalizeText(o.produto) + ' ';
      if (tipos.some(t => t.catalogo.some(p => contemPalavra(nome, p)))) return true;
      return itens.some(item => item.length > 3 && (nome.includes(item) || item.includes(nome.trim())));
    })
    .sort((a, b) => valorAvista(a) - valorAvista(b));
}

const CHAVE_CHAMADOS = 'lista-ofertas-chamados';

export function ListaOfertasParceira({ clientes, catalogoUrl, waLink, registrarContato, onTotal }: Props) {
  const [ofertas, setOfertas] = useState<OfertaCatalogo[] | null>(null);
  const [erro, setErro] = useState(false);
  const [escolha, setEscolha] = useState<Record<string, number>>({});
  const [chamados, setChamados] = useState<Record<string, number>>({});
  const [podeCopiarFoto, setPodeCopiarFoto] = useState(false);
  const fotos = useRef<Map<string, Blob>>(new Map());
  const hoje = hojeSP();

  useEffect(() => {
    fetch('/ofertas-natal.json')
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then((d: OfertaCatalogo[]) => setOfertas(d))
      .catch(() => setErro(true));
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE_CHAMADOS) || '{}') as Record<string, number>;
      const limite = Date.now() - 7 * 864e5;
      setChamados(Object.fromEntries(Object.entries(salvo).filter(([, t]) => t > limite)));
    } catch { /* sem armazenamento */ }
    setPodeCopiarFoto(typeof window.ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function');
  }, []);

  const vigentes = useMemo(() => (ofertas || []).filter(o => !encerrada(o, hoje)), [ofertas, hoje]);

  // quem recebe: sem atraso, com telefone, sem contato nos últimos 7 dias e que
  // ainda não recebeu oferta por essa lista. Crédito liberado, carnê terminando
  // e VIP vêm primeiro.
  const lista = useMemo(() => {
    if (vigentes.length === 0) return [];
    const out: { cliente: ClienteLista; motivo: string; peso: number; opcoes: OfertaCatalogo[] }[] = [];
    clientes.forEach(c => {
      if (c.status === 'ATRASADO' || !c.telefone) return;
      if (chamados[c.id]) return;
      if (c.ultimo_contato && (Date.now() - new Date(`${c.ultimo_contato}T12:00:00`).getTime()) / 864e5 < 7) return;
      const opcoes = ofertasDoCliente(c.produto, vigentes);
      if (opcoes.length === 0) return;
      let motivo = 'Já comprou esse tipo de produto';
      let peso = 0;
      if (c.diasParaTermino !== null && c.diasParaTermino <= 0) { motivo = 'Crédito liberado'; peso = 3; }
      else if (c.diasParaTermino !== null && c.diasParaTermino <= 30) { motivo = 'Carnê terminando'; peso = 2; }
      else if (c.isVip) { motivo = 'Cliente VIP'; peso = 1; }
      out.push({ cliente: c, motivo, peso, opcoes });
    });
    return out.sort((a, b) => b.peso - a.peso).slice(0, 40);
  }, [clientes, vigentes, chamados]);

  useEffect(() => { onTotal?.(lista.length); }, [lista.length, onTotal]);

  // deixa as fotos prontas em PNG: a cópia precisa sair na hora do toque
  useEffect(() => {
    if (!podeCopiarFoto) return;
    lista.forEach(({ cliente, opcoes }) => {
      const o = opcoes[escolha[cliente.id] ?? 0];
      if (!o?.imagem || fotos.current.has(o.imagem)) return;
      const caminho = o.imagem;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext('2d')?.drawImage(img, 0, 0);
        canvas.toBlob(b => { if (b) fotos.current.set(caminho, b); }, 'image/png');
      };
      img.src = caminho;
    });
  }, [lista, escolha, podeCopiarFoto]);

  function chamar(c: ClienteLista, o: OfertaCatalogo) {
    const foto = o.imagem ? fotos.current.get(o.imagem) : undefined;
    if (podeCopiarFoto && foto) {
      try { navigator.clipboard.write([new ClipboardItem({ 'image/png': foto })]).catch(() => {}); } catch { /* só texto */ }
    }
    setChamados(prev => {
      const novo = { ...prev, [c.id]: Date.now() };
      try { localStorage.setItem(CHAVE_CHAMADOS, JSON.stringify(novo)); } catch { /* sem armazenamento */ }
      return novo;
    });
    registrarContato(c.id, `Oferta: ${o.produto}`);
  }

  if (erro) return <p className="assistente-vazio">Não consegui carregar as ofertas agora. Tenta de novo daqui a pouco.</p>;
  if (!ofertas) return <p className="assistente-vazio">Carregando ofertas...</p>;
  if (vigentes.length === 0) {
    return (
      <p className="assistente-vazio">
        As ofertas do catálogo de Natal já encerraram. Quando o Felipe colocar o catálogo novo, essa lista volta sozinha. 😊
      </p>
    );
  }

  const ultimoDia = vigentes.map(o => o.validoAte).filter(Boolean).sort().pop();
  const ultimoDiaBR = ultimoDia ? ultimoDia.split('-').reverse().slice(0, 2).join('/') : null;

  return (
    <>
      <div className="assistente-intro">
        <strong>🎁 Lista de Ofertas</strong>
        <p>
          Cada pessoa aqui já comprou um produto parecido com uma oferta do catálogo que está valendo
          {ultimoDiaBR ? <> até <b>{ultimoDiaBR}</b></> : null}. Toque em <b>Chamar</b>: a mensagem vem pronta com preço e página do catálogo, e sai do número do Felipe.
          {podeCopiarFoto ? <> A foto já fica copiada: na conversa é só <b>Colar</b>.</> : null}
          {' '}Quem foi chamado sai da lista.
        </p>
      </div>
      {lista.length === 0 ? (
        <p className="assistente-vazio">Ninguém da carteira combina com as ofertas que estão valendo, ou todo mundo já foi chamado. Avisa o Felipe. 😊</p>
      ) : (
        <div className="acao-dia-list">
          {lista.map(({ cliente, motivo, opcoes }) => {
            const idx = Math.min(escolha[cliente.id] ?? 0, opcoes.length - 1);
            const o = opcoes[idx];
            return (
              <div key={cliente.id} className="acao-dia-item lista-oferta-item">
                {o.miniatura || o.imagem ? (
                  <img src={o.miniatura || o.imagem!} alt="" className="lista-oferta-thumb" loading="lazy" onClick={() => window.open(o.imagem || o.miniatura!, '_blank')} />
                ) : (
                  <Gift size={15} color="var(--gold)" />
                )}
                <div className="acao-dia-texto">
                  <strong>{cliente.nome}</strong> — {motivo}
                  <div className="lista-oferta-produto">
                    {opcoes.length > 1 ? (
                      <select value={idx} onChange={e => setEscolha(prev => ({ ...prev, [cliente.id]: Number(e.target.value) }))}>
                        {opcoes.map((op, i) => <option key={i} value={i}>{op.produto} · {op.avista}</option>)}
                      </select>
                    ) : (
                      <span>{o.produto} · {o.avista}</span>
                    )}
                  </div>
                </div>
                <a
                  className="mini-btn wa-mini"
                  href={waLink(cliente.telefone, mensagemOferta(o, cliente.nome, catalogoUrl))}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => chamar(cliente, o)}
                >
                  <MessageCircle size={12} /> Chamar
                </a>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
