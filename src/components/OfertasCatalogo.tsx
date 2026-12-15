'use client';

// Ofertas do catálogo de Natal (tabloide CEM, dez/2026).
// Os dados ficam em public/ofertas-natal.json (gerado da planilha de ofertas),
// sem passar pelo banco: é só leitura, não mexe na tabela `ofertas`.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Download, MessageCircle, Search, ShoppingBag } from 'lucide-react';
import { Cliente, STATUS } from '@/types';
import { normalizeText } from '@/lib/produtos';

export interface OfertaCatalogo {
  pagina: number;
  produto: string;
  caracteristicas: string | null;
  avista: string;
  parcelas: string;
  valorParcela: string;
  totalPrazo: string;
  forma: string;
  taxa: string;
  validade: string;
  validoAte: string | null; // AAAA-MM-DD
  imagem?: string | null; // foto recortada do catálogo (public/ofertas-natal/)
  miniatura?: string | null;
}

interface Props {
  clients: Cliente[];
  catalogoUrl: string;
  compativeis: (produto: string) => Cliente[];
  enviarWhatsApp: (cliente: Cliente, texto: string) => void;
}

function hojeSP() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function encerrada(o: OfertaCatalogo, hoje: string) {
  return !!o.validoAte && o.validoAte < hoje;
}

function precoLinha(o: OfertaCatalogo) {
  return `${o.avista} à vista ou ${o.parcelas} de ${o.valorParcela} ${o.forma} (total ${o.totalPrazo})`;
}

function mensagem(o: OfertaCatalogo, nome: string, catalogoUrl: string) {
  const primeiro = (nome || '').trim().split(' ')[0] || '';
  return `Oi ${primeiro}! Aqui é o Felipe, das Lojas CEM. 🎄\n\n`
    + `Separei uma oferta de Natal que combina com você:\n`
    + `*${o.produto}*${o.caracteristicas ? ` (${o.caracteristicas})` : ''}\n`
    + `${precoLinha(o)}\n`
    + `Taxa: ${o.taxa}. Válida ${o.validade}.\n\n`
    + `Está na página ${o.pagina} do catálogo: ${catalogoUrl}#page=${o.pagina}\n\n`
    + `Quer que eu reserve?`;
}

async function baixarFoto(o: OfertaCatalogo) {
  if (!o.imagem) return;
  try {
    const res = await fetch(o.imagem);
    const blob = await res.blob();
    const base = normalizeText(o.produto).replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'oferta';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch {
    window.open(o.imagem, '_blank');
  }
}

export function OfertasCatalogo({ clients, catalogoUrl, compativeis, enviarWhatsApp }: Props) {
  const [ofertas, setOfertas] = useState<OfertaCatalogo[] | null>(null);
  const [erro, setErro] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const [expandida, setExpandida] = useState<number | null>(null);
  const [outroCliente, setOutroCliente] = useState<Record<number, string>>({});
  // Foto junto com a mensagem: no celular, o compartilhamento do sistema manda
  // a foto e o texto juntos pro WhatsApp. No computador (WhatsApp Web) isso não
  // existe, então lá segue o link de texto que abre direto a conversa do cliente.
  const [podeMandarFoto, setPodeMandarFoto] = useState(false);
  const fotos = useRef<Map<string, File>>(new Map());

  useEffect(() => {
    try {
      const toque = window.matchMedia('(pointer: coarse)').matches;
      const teste = new File([new Blob()], 'teste.jpg', { type: 'image/jpeg' });
      setPodeMandarFoto(toque && typeof navigator.canShare === 'function' && navigator.canShare({ files: [teste] }));
    } catch {
      setPodeMandarFoto(false);
    }
  }, []);

  // baixa a foto quando a oferta é aberta, pra o compartilhamento sair na hora
  // do toque (o celular só deixa compartilhar logo depois de um toque)
  useEffect(() => {
    if (!podeMandarFoto || expandida === null || !ofertas) return;
    const o = ofertas[expandida];
    if (!o?.imagem || fotos.current.has(o.imagem)) return;
    const caminho = o.imagem;
    fetch(caminho)
      .then(r => (r.ok ? r.blob() : Promise.reject()))
      .then(b => {
        const nome = (normalizeText(o.produto).replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'oferta') + '.jpg';
        fotos.current.set(caminho, new File([b], nome, { type: 'image/jpeg' }));
      })
      .catch(() => {});
  }, [podeMandarFoto, expandida, ofertas]);

  function enviar(o: OfertaCatalogo, c: Cliente) {
    const texto = mensagem(o, c.nome, catalogoUrl);
    const foto = o.imagem ? fotos.current.get(o.imagem) : undefined;
    if (podeMandarFoto && foto && navigator.canShare?.({ files: [foto], text: texto })) {
      // cópia do texto, caso o WhatsApp do aparelho mande só a foto
      navigator.clipboard?.writeText(texto).catch(() => {});
      navigator.share({ files: [foto], text: texto }).catch(err => {
        if ((err as Error)?.name !== 'AbortError') enviarWhatsApp(c, texto);
      });
      return;
    }
    enviarWhatsApp(c, texto);
  }
  const hoje = hojeSP();

  useEffect(() => {
    fetch('/ofertas-natal.json')
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then((d: OfertaCatalogo[]) => setOfertas(d))
      .catch(() => setErro(true));
  }, []);

  // vigentes primeiro, depois as encerradas (ficam como referência de preço)
  const lista = useMemo(() => {
    if (!ofertas) return [];
    const q = normalizeText(busca.trim());
    return ofertas
      .map((o, idx) => ({ o, idx }))
      .filter(({ o }) => !q || normalizeText(`${o.produto} ${o.caracteristicas || ''}`).includes(q))
      .sort((a, b) => Number(encerrada(a.o, hoje)) - Number(encerrada(b.o, hoje)) || a.idx - b.idx);
  }, [ofertas, busca, hoje]);

  const vigentes = ofertas ? ofertas.filter(o => !encerrada(o, hoje)).length : 0;

  return (
    <div className="tendencia-card">
      <button type="button" className="tendencia-header tendencia-header-toggle" onClick={() => setAberto(a => !a)}>
        <div className="tendencia-title">
          <ShoppingBag size={15} /> Ofertas de Natal do catálogo ({ofertas ? `${vigentes} valendo` : '...'})
        </div>
        <ChevronDown size={16} style={{ transform: aberto ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }} />
      </button>
      {aberto && (
        <div style={{ marginTop: 10 }}>
          {erro && <div className="gerente-vendedor-vazio">Não consegui carregar as ofertas do catálogo.</div>}
          {ofertas && (
            <>
              <div className="oferta-form">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Search size={14} />
                  <input
                    placeholder="Buscar produto (ex: geladeira, TV 55, Moto g)"
                    value={busca}
                    onChange={e => setBusca(e.target.value)}
                    style={{ flex: 1 }}
                  />
                </div>
              </div>
              <div className="oferta-obs" style={{ marginBottom: 8 }}>
                {ofertas.length} ofertas do catálogo, {vigentes} valendo hoje. As encerradas ficam no fim, só como referência de preço.
              </div>
              {lista.length === 0 && <div className="gerente-vendedor-vazio">Nenhuma oferta encontrada.</div>}
              {lista.map(({ o, idx }) => {
                const fechada = encerrada(o, hoje);
                const aberta = expandida === idx;
                const comb = fechada ? [] : compativeis(o.produto);
                return (
                  <div key={idx} className="oferta-card" style={fechada ? { opacity: 0.6 } : undefined}>
                    <div className="oferta-card-header" onClick={() => setExpandida(aberta ? null : idx)}>
                      <div className="oferta-card-main">
                        {o.imagem && (
                          <img
                            src={o.miniatura || o.imagem}
                            alt={o.produto}
                            loading="lazy"
                            className="oferta-thumb"
                            onClick={e => { e.stopPropagation(); window.open(o.imagem!, '_blank'); }}
                          />
                        )}
                        <div>
                          <div className="oferta-produto">{o.produto}</div>
                          <div className="oferta-obs"><strong>{o.avista}</strong> à vista ou {o.parcelas} de {o.valorParcela}</div>
                          <div className="oferta-obs">{fechada ? `Encerrada (valia ${o.validade})` : `Válida ${o.validade}`}</div>
                        </div>
                      </div>
                      <div className="oferta-card-actions">
                        {fechada
                          ? <span className="usuario-badge">encerrada</span>
                          : <span className="usuario-badge">{comb.length} compatível{comb.length !== 1 ? 'eis' : ''}</span>}
                      </div>
                    </div>
                    {aberta && (
                      <div className="oferta-clientes">
                        {o.imagem && (
                          <button type="button" className="duplicado-btn merge" style={{ marginBottom: 10 }} onClick={() => baixarFoto(o)}>
                            <Download size={12} /> Baixar foto
                          </button>
                        )}
                        {o.caracteristicas && <div className="oferta-obs">{o.caracteristicas}</div>}
                        <div className="oferta-obs">{precoLinha(o)}</div>
                        <div className="oferta-obs">Taxa: {o.taxa}</div>
                        <a
                          href={`${catalogoUrl}#page=${o.pagina}`}
                          target="_blank"
                          rel="noreferrer"
                          className="oferta-link"
                        >
                          Ver no catálogo (página {o.pagina})
                        </a>
                        {fechada ? (
                          <div className="oferta-obs" style={{ marginTop: 8 }}>Oferta encerrada, não dá pra mandar pro cliente por esse preço.</div>
                        ) : (
                          <>
                            {comb.length > 0 && (
                              <>
                                <div className="oferta-clientes-title" style={{ marginTop: 10 }}>Combina com:</div>
                                {comb.map(c => (
                                  <div key={c.id} className="duplicado-item">
                                    <div className="duplicado-info">
                                      <span className="duplicado-nome">{c.nome}</span>
                                      <span className="duplicado-status">{STATUS[c.status]?.label || c.status}</span>
                                    </div>
                                    <button type="button" className="duplicado-btn merge" onClick={() => enviar(o, c)}>
                                      <MessageCircle size={12} /> {podeMandarFoto && o.imagem ? 'WhatsApp + foto' : 'WhatsApp'}
                                    </button>
                                  </div>
                                ))}
                              </>
                            )}
                            <div className="oferta-outro-cliente">
                              <select
                                className="usuario-select"
                                value={outroCliente[idx] || ''}
                                onChange={e => setOutroCliente(prev => ({ ...prev, [idx]: e.target.value }))}
                              >
                                <option value="">Enviar pra outro cliente...</option>
                                {clients.filter(c => !comb.some(cc => cc.id === c.id)).map(c => (
                                  <option key={c.id} value={c.id}>{c.nome}</option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="duplicado-btn merge"
                                disabled={!outroCliente[idx]}
                                onClick={() => {
                                  const c = clients.find(x => x.id === outroCliente[idx]);
                                  if (c) enviar(o, c);
                                }}
                              >
                                Enviar
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
