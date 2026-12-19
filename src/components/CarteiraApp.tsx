'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, Plus, Phone, MessageCircle, X, Pencil, Trash2,
  Clock, Users, AlertTriangle, Download, LogOut, Flame,
  Snowflake, Star, Target, Check, Gift, Repeat, Handshake,
  ChevronDown, Zap, CalendarDays, Wallet, Trophy, TrendingUp, Coins, ClipboardList, Bell, Rocket,
  ListChecks, Activity, BarChart3, PhoneOff, MapPin, BadgePercent, ShoppingBag, Funnel, Sun, Moon,
  KanbanSquare, List, Bot, Send, HelpCircle, ChevronLeft, Store,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Cliente, StatusKey, STATUS, STATUS_ORDER, FORMA_PAGAMENTO, Interacao, Lembrete, MetaHistorico, Oferta, VendaHistoricoMensal } from '@/types';
import {
  type CategoriaProduto, CATEGORIA_LABELS, CATEGORIA_TAXA, CATEGORIA_ORDEM, SALARIO_MINIMO_GARANTIDO,
  PRODUTOS_SUGERIDOS, normalizeText, splitProdutos, categoriaProduto, valorPorCategoria, comissaoVenda,
  analisarItemProduto,
} from '@/lib/produtos';
import { HelpTip } from '@/components/HelpTip';
import { OfertasCatalogo } from '@/components/OfertasCatalogo';
import { ListaOfertasParceira } from '@/components/ListaOfertasParceira';
import { ConfirmModal } from '@/components/ConfirmModal';
import { OnboardingTour } from '@/components/OnboardingTour';

/* ---------------------------------- utils ---------------------------------- */

const overlayMotion = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.15 },
};

const modalMotion = {
  initial: { opacity: 0, scale: 0.96, y: 12 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.96, y: 12 },
  transition: { duration: 0.18, ease: 'easeOut' as const },
};

function formatBRL(v: number | null | undefined) {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  if (isNaN(n)) return '—';
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function formatDateBR(iso: string | null | undefined) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return '—';
  return `${d}/${m}/${y}`;
}
/** Conta dias úteis (segunda a sábado — sem domingo) de hoje até o fim do mês, incluindo
 * hoje. Usado pra "dias restantes"/"vender por dia" refletirem dias que você realmente
 * trabalha, não dias corridos do calendário. */
function diasUteisRestantes(now: Date, diasNoMes: number): number {
  let count = 0;
  for (let dia = now.getDate(); dia <= diasNoMes; dia++) {
    if (new Date(now.getFullYear(), now.getMonth(), dia).getDay() !== 0) count++;
  }
  return Math.max(1, count);
}
/** "2026-08-01" vira meia-noite UTC se passar direto pro construtor de Date — em fuso
 * negativo (Brasil) isso "escorrega" pro dia/mês anterior na hora de ler ano/mês/dia
 * local. Sempre usar isso pra data-only (sem horário) em vez de `new Date(iso)`. */
function parseDataLocal(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}
const WEEKDAY_ABBR = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
function weekdayAbbrev(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return WEEKDAY_ABBR[new Date(y, m - 1, d).getDay()];
}
function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)));
}
function monthKey(iso: string) { return iso.slice(0, 7); }
function monthLabel(key: string) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}
function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1 + Number(months), d);
}
function daysBetween(a: Date, b: Date) {
  const x = new Date(a); x.setHours(0, 0, 0, 0);
  const y = new Date(b); y.setHours(0, 0, 0, 0);
  return Math.round((y.getTime() - x.getTime()) / 86400000);
}
function daysUntil(date: Date) { return daysBetween(new Date(), date); }
function daysSince(iso: string) { return daysBetween(new Date(iso), new Date()); }
function monthsElapsed(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const now = new Date();
  let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  if (now.getDate() < d) months -= 1;
  return Math.max(0, months);
}
function onlyDigits(s: string | null | undefined) { return (s || '').replace(/\D/g, ''); }
function firstName(nome: string) { return (nome || '').trim().split(' ')[0] || ''; }
/** Formata um Date pelos componentes LOCAIS (ano/mês/dia) — `toISOString()` converte pra
 * UTC antes de formatar, o que troca de dia mais cedo que a meia-noite local sempre que o
 * fuso é negativo (Brasil): depois das 21h já mostra o dia seguinte como "hoje". */
function localIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dia}`;
}
function todayIso() { return localIso(new Date()); }

/** dias até o próximo aniversário (0 = hoje), null se sem data */
function daysUntilBirthday(iso: string | null): number | null {
  if (!iso) return null;
  const [, m, d] = iso.split('-').map(Number);
  const now = new Date();
  let next = new Date(now.getFullYear(), m - 1, d);
  if (daysBetween(now, next) < 0) next = new Date(now.getFullYear() + 1, m - 1, d);
  return daysUntil(next);
}

/* ------------------------------- WhatsApp scripts ------------------------------- */

type ScriptDef = { label: string; icon: typeof MessageCircle; build: (nome: string, produto: string | null) => string };

type ScriptKey = 'posvenda' | 'atraso' | 'carne' | 'carneEncerrado' | 'reativacao' | 'aniversario' | 'indicacao' | 'entrega';

const HORARIO_ESPECIAL = '\n\n⏰ Esse mês tô em horário especial, das 12h45 às 22h — as condições de Natal são comigo, então me procura direto que eu garanto pra você! 🎄';

const SCRIPTS: Record<ScriptKey, ScriptDef> = {
  posvenda: {
    label: 'Pós-venda + Natal',
    icon: MessageCircle,
    build: (nome, produto) => `Oi ${firstName(nome)}! Aqui é o Felipe, das Lojas CEM.\n\nTudo certo com ${produto || 'sua compra'}? 😊\n\nAproveito pra avisar que as condições de Natal tão ótimas. Se quiser presentear alguém ou completar algo aí em casa, me fala que eu te ajudo a escolher!${HORARIO_ESPECIAL}`,
  },
  atraso: {
    label: 'Parcela em atraso (lembrete)',
    icon: AlertTriangle,
    build: (nome) => `Oi ${firstName(nome)}! Aqui é o Felipe, das Lojas CEM. Passando só pra lembrar com carinho que sua parcela está em aberto 😊 Se precisar de ajuda pra regularizar ou combinar uma data, é só me chamar que a gente dá um jeito juntos!`,
  },
  carne: {
    label: 'Carnê terminando (Natal)',
    icon: Repeat,
    build: (nome) => `Oi ${firstName(nome)}! Aqui é o Felipe, das Lojas CEM.\n\nVi que seu carnê tá quase no fim, e isso é ótimo: seu crédito já vai liberando bem na hora do Natal. 🎄\n\nQuer que eu já deixe algo separado pra você garantir antes de acabar o estoque de fim de ano?${HORARIO_ESPECIAL}`,
  },
  carneEncerrado: {
    label: 'Crédito liberado (Natal)',
    icon: Repeat,
    build: (nome) => `Oi ${firstName(nome)}! Aqui é o Felipe, das Lojas CEM. 🎄\n\nBoa notícia de Natal: seu carnê já tá quitadinho, então seu crédito na loja já está liberado de novo!\n\nVai presentear alguém esse ano ou renovar algo aí em casa?${HORARIO_ESPECIAL}`,
  },
  reativacao: {
    label: 'Reativação (Natal)',
    icon: Zap,
    build: (nome) => `Oi ${firstName(nome)}, quanto tempo! 😊 Aqui é o Felipe, das Lojas CEM.\n\nFim de ano eu sempre lembro dos clientes que me ajudaram a crescer, e você é um deles. Tá precisando de algo pra casa ou pra presentear nesse Natal? Chegou bastante novidade boa!${HORARIO_ESPECIAL}`,
  },
  aniversario: {
    label: 'Aniversário',
    icon: Gift,
    build: (nome) => `Parabéns, ${firstName(nome)}! 🎉🎂 Aqui é o Felipe, das Lojas CEM, e toda a equipe te deseja um ano incrível. E já separei uma condição especial de aniversário pra você, se quiser dar uma olhada!`,
  },
  indicacao: {
    label: 'Pedido de indicação (Natal)',
    icon: Handshake,
    build: (nome) => `Oi ${firstName(nome)}! Aqui é o Felipe, das Lojas CEM.\n\nFico muito feliz que você é cliente da gente. 🙏\n\nEsse Natal, se você conhece alguém querendo dar um presente bom, me passa o contato? Cuido da pessoa com o mesmo carinho que cuidei de você!${HORARIO_ESPECIAL}`,
  },
  entrega: {
    label: 'Entrega antes do Natal 🎄',
    icon: Clock,
    build: (nome, produto) => `Oi ${firstName(nome)}! Aqui é o Felipe, das Lojas CEM.\n\nPassando rápido: pra chegar certinho antes do Natal, o ideal é já ir fechando. 🎄\n\nSe quiser garantir ${produto ? `o(a) ${produto}` : 'o que a gente conversou'}, eu seguro pra você agora e já encaminho a entrega. Fecho pra você?${HORARIO_ESPECIAL}`,
  },
};

/* Catálogo completo — PDF oficial da Lojas CEM (atualiza sozinho). Enviado como link no WhatsApp. */
const CATALOGO_URL = 'https://lojas-cem-p-s-venda-minha-carteira.vercel.app/catalogo-cem.pdf';
const catalogoMsg = (nome: string) => `Oi ${firstName(nome)}! Aqui é o Felipe, das Lojas CEM. 🎄\n\nDá uma olhada no nosso catálogo de ofertas completo de Natal:\n${CATALOGO_URL}`;

// prospect ainda não comprou — scripts focados em trazer pra loja e fechar negócio,
// não em pós-venda (que pressupõe uma compra já feita)
type ProspectScriptKey = 'abordagem' | 'reforco' | 'condicao' | 'convite' | 'urgencia';

const PROSPECT_SCRIPTS: Record<ProspectScriptKey, ScriptDef> = {
  abordagem: {
    label: 'Primeiro contato',
    icon: Handshake,
    build: (nome, produto) => `Oi ${firstName(nome)}! Aqui é o Felipe, das Lojas CEM 😊 Vi que você se interessou ${produto ? `pelo(a) ${produto}` : 'por um dos nossos produtos'} — separei umas opções bem legais e condições que cabem no seu bolso. Posso te mandar os detalhes agora?`,
  },
  reforco: {
    label: 'Reforçar interesse',
    icon: MessageCircle,
    build: (nome, produto) => `Oi ${firstName(nome)}, tudo bem? Aqui é o Felipe, das Lojas CEM. Passando pra saber se você ainda está de olho ${produto ? `no(a) ${produto}` : 'naquele produto'} 🙂 Separei uma condição bem em conta — quer que eu te conte os detalhes?`,
  },
  condicao: {
    label: 'Condição especial pra fechar',
    icon: BadgePercent,
    build: (nome, produto) => `${firstName(nome)}, boa notícia! Consegui liberar uma condição especial ${produto ? `pro(a) ${produto}` : 'pra você'} — entrada facilitada e parcelas que cabem certinho no seu bolso. Vale só até essa semana, bora fechar? 🔥`,
  },
  convite: {
    label: 'Convite pra loja',
    icon: MapPin,
    build: (nome, produto) => `Oi ${firstName(nome)}! Que tal passar aqui na loja essa semana? Assim você vê ${produto ? `o(a) ${produto}` : 'os produtos'} de pertinho, sente a qualidade, e eu já te ajudo com a melhor condição de pagamento na hora. Qual dia fica melhor pra você?`,
  },
  urgencia: {
    label: 'Últimas unidades',
    icon: Flame,
    build: (nome, produto) => `${firstName(nome)}, corre que separei ${produto ? `um(a) ${produto}` : 'uma unidade'} com a condição que combinamos, mas o estoque tá acabando! Posso guardar pra você até amanhã?`,
  },
};

// indicado pela loja — cliente que acabou de quitar o carnê, ainda não é cliente
// "novo" de fato: o foco é parabenizar e descobrir o próximo produto de interesse,
// não repetir os scripts genéricos de prospect (que pressupõem interesse já sinalizado)
type IndicadoLojaScriptKey = 'parabenizacao' | 'reforco' | 'convite' | 'condicao';

const INDICADO_LOJA_SCRIPTS: Record<IndicadoLojaScriptKey, ScriptDef> = {
  parabenizacao: {
    label: 'Parabenizar + perguntar próxima compra',
    icon: Gift,
    build: (nome) => `Oi ${firstName(nome)}! Aqui é o Felipe, das Lojas CEM 🎉 Parabéns por quitar seu carnê! Fico muito feliz que você confiou na gente. Aproveitando, me conta: qual vai ser o próximo produto pra sua casa? Assim já separo as melhores condições pra você!`,
  },
  reforco: {
    label: 'Reforçar (sem resposta)',
    icon: MessageCircle,
    build: (nome) => `Oi ${firstName(nome)}, tudo bem? Aqui é o Felipe, das Lojas CEM. Fiquei pensando em você depois que quitou o carnê — já tem em mente algo novo pra casa? Geladeira, TV, sofá, guarda-roupa... me conta que eu já vejo a melhor condição!`,
  },
  convite: {
    label: 'Convite pra loja',
    icon: MapPin,
    build: (nome) => `Oi ${firstName(nome)}! Já que seu carnê tá quitadinho, seu crédito na loja já libera de novo 🎉 Que tal passar aqui essa semana pra ver as novidades de pertinho? Qual dia fica melhor pra você?`,
  },
  condicao: {
    label: 'Condição especial (bom pagador)',
    icon: BadgePercent,
    build: (nome) => `${firstName(nome)}, boa notícia! Como você é um ótimo pagador, consegui liberar uma condição especial pra sua próxima compra — entrada facilitada e parcelas que cabem certinho no seu bolso. Me conta o que você tá precisando que eu já te mando os detalhes!`,
  },
};

function waLinkWithText(telefone: string, text: string) {
  const digits = onlyDigits(telefone);
  const phone = digits.length > 0 && digits.length <= 11 ? `55${digits}` : digits;
  return `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(text)}`;
}

// disparo em massa — junta os 3 grupos de scripts numa lista só, com chave
// prefixada (grupo:chave) pra alimentar um único <select> no modal de disparo
type ScriptOption = { key: string; label: string; group: string; def: ScriptDef };

const DISPARO_SCRIPT_OPTIONS: ScriptOption[] = [
  ...Object.entries(SCRIPTS).map(([key, def]) => ({ key: `cliente:${key}`, label: def.label, group: 'Cliente', def })),
  ...Object.entries(PROSPECT_SCRIPTS).map(([key, def]) => ({ key: `prospect:${key}`, label: def.label, group: 'Prospect', def })),
  ...Object.entries(INDICADO_LOJA_SCRIPTS).map(([key, def]) => ({ key: `indicado:${key}`, label: def.label, group: 'Indicado pela loja', def })),
];

const DISPARO_SCRIPT_BY_KEY: Record<string, ScriptDef> = Object.fromEntries(
  DISPARO_SCRIPT_OPTIONS.map(o => [o.key, o.def])
);

const OBSERVACOES_SUGERIDAS = [
  'Verificar se recebeu o produto corretamente',
  'Perguntar se está gostando do produto',
  'Confirmar se a instalação/montagem foi feita sem problemas',
  'Tirar dúvidas sobre o uso do produto',
  'Verificar satisfação com o atendimento',
  'Perguntar se já indicou pra alguém',
];

/** script padrão pra um cliente quando o disparo em massa está no modo "Automático" */
function scriptAutoPara(c: Cliente): ScriptDef {
  if (c.origem === 'Indicado pela loja') return INDICADO_LOJA_SCRIPTS.parabenizacao;
  if (c.status === 'PROSPECT') return PROSPECT_SCRIPTS.abordagem;
  return SCRIPTS.posvenda;
}

/* ------------------------------- tipos derivados ------------------------------- */

type EnrichedCliente = Cliente & {
  terminoDate: Date | null;
  diasParaTermino: number | null;
  diasParaAniversario: number | null;
  diasDesdeContato: number | null;
  temperatura: 'quente' | 'morno' | 'frio';
  isVip: boolean;
  indicacoesFeitas: number;
};

type AcaoDoDia = {
  cliente: EnrichedCliente;
  motivo: string;
  icon: typeof AlertTriangle;
  cor: string;
  prioridade: number;
  script: ScriptDef;
};

/** resumo de contatos feitos (via WhatsApp) com um cliente — contado a partir de cada clique
 * num script de mensagem, registrado como interação. `recentes` traz os últimos assuntos. */
type ContatoResumo = {
  count: number;
  recentes: { data: string; assunto: string }[];
};

const emptyForm: Cliente = {
  id: '', nome: '', telefone: '', produto: '', forma_pagamento: 'PARCELADO',
  valor_total: null, valor_sinal: null, valor_parcela: null, numero_parcelas: null,
  data_compra: localIso(new Date()),
  dia_vencimento: null, status: 'ATIVO', observacoes: '', proximo_contato: null,
  data_nascimento: null, indicado_por: null, ultimo_contato: null, data_conversao: null, origem: null,
};

/* ---------------------------------- motion helpers ---------------------------------- */

function useCountUp(target: number, duration = 900) {
  const [value, setValue] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    const from = fromRef.current;
    const start = performance.now();
    let raf: number;
    function tick(now: number) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(from + (target - from) * eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = target;
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  return value;
}

function ripple(e: React.MouseEvent<HTMLElement>) {
  const target = e.currentTarget;
  const rect = target.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 1.4;
  const span = document.createElement('span');
  span.className = 'ripple-effect';
  span.style.width = `${size}px`;
  span.style.height = `${size}px`;
  span.style.left = `${e.clientX - rect.left - size / 2}px`;
  span.style.top = `${e.clientY - rect.top - size / 2}px`;
  target.appendChild(span);
  setTimeout(() => span.remove(), 650);
}

function Confetti() {
  const pieces = useMemo(() => Array.from({ length: 46 }, (_, i) => ({
    id: i,
    left: Math.random() * 100,
    delay: Math.random() * 0.5,
    duration: 2.4 + Math.random() * 1.4,
    color: ['#F2600C', '#FFC93C', '#0F3D8C', '#3F6B4A', '#FFB238'][i % 5],
    width: 6 + Math.random() * 5,
  })), []);
  return (
    <div className="confetti-overlay" aria-hidden="true">
      {pieces.map(p => (
        <span
          key={p.id}
          className="confetti-piece"
          style={{
            left: `${p.left}%`,
            width: p.width,
            height: p.width * 1.7,
            background: p.color,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
          }}
        />
      ))}
    </div>
  );
}

/* ---------------------------------- UI bits ---------------------------------- */

function StampBadge({ statusKey }: { statusKey: StatusKey }) {
  const s = STATUS[statusKey] || STATUS.ATIVO;
  return <div className="stamp" style={{ color: s.color, borderColor: s.color }}>{s.label}</div>;
}

function Termometro({ t }: { t: 'quente' | 'morno' | 'frio' }) {
  if (t === 'quente') return <span className="termo termo-quente" title="Contato recente"><Flame size={12} /> Quente</span>;
  if (t === 'morno') return <span className="termo termo-morno" title="Sem contato há um tempo">🙂 Morno</span>;
  return <span className="termo termo-frio" title="Esfriando — reative o contato"><Snowflake size={12} /> Frio</span>;
}

function WaMenu({ c, onClose, anchorRect, onEnviar }: { c: Cliente; onClose: () => void; anchorRect: DOMRect; onEnviar: (assunto: string) => void }) {
  useEffect(() => {
    function onDocClick() { onClose(); }
    document.addEventListener('click', onDocClick);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('click', onDocClick);
      window.removeEventListener('scroll', onClose, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const style: React.CSSProperties = {
    position: 'fixed',
    top: Math.min(anchorRect.bottom + 6, window.innerHeight - 220),
    left: Math.min(anchorRect.left, window.innerWidth - 236),
  };

  const isProspect = c.status === 'PROSPECT';
  const isIndicadoLoja = c.origem === 'Indicado pela loja';
  const scripts: ScriptDef[] = isIndicadoLoja
    ? Object.values(INDICADO_LOJA_SCRIPTS)
    : isProspect ? Object.values(PROSPECT_SCRIPTS) : Object.values(SCRIPTS);

  return createPortal(
    <div className="wa-menu" style={style} onClick={(e) => e.stopPropagation()}>
      <div className="wa-menu-title">{isIndicadoLoja ? 'Parabenizar e oferecer' : isProspect ? 'Trazer pra loja' : 'Escolha o script'}</div>
      {scripts.map((s) => {
        const Icon = s.icon;
        return (
          <a
            key={s.label}
            className="wa-menu-item"
            href={waLinkWithText(c.telefone, s.build(c.nome, c.produto))}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => { onEnviar(s.label); onClose(); }}
          >
            <Icon size={14} /> {s.label}
          </a>
        );
      })}
      <a
        className="wa-menu-item"
        href={waLinkWithText(c.telefone, catalogoMsg(c.nome))}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => { onEnviar('Catálogo completo'); onClose(); }}
      >
        <Download size={14} /> Catálogo completo
      </a>
    </div>,
    document.body
  );
}

function formatCompactBRL(v: number) {
  if (v <= 0) return '';
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace('.', ',')}mil`;
  return String(Math.round(v));
}

function TendenciaChart({
  data, diaSelecionado, onDayClick,
}: {
  data: { iso: string; valor: number }[];
  diaSelecionado: string | null;
  onDayClick: (iso: string) => void;
}) {
  const trackHeight = 96;
  const max = Math.max(1, ...data.map(d => d.valor));
  const maiorValor = Math.max(0, ...data.map(d => d.valor));
  const melhorIdx = maiorValor > 0 ? data.findIndex(d => d.valor === maiorValor) : -1;
  const hojeIdx = data.length - 1;

  return (
    <div className="tendencia-chart-wrap">
      <div className="tendencia-bars" style={{ height: trackHeight }}>
        {data.map((d, i) => {
          const barH = d.valor > 0 ? Math.max(4, Math.round((d.valor / max) * trackHeight)) : 2;
          const isPeak = i === melhorIdx;
          const clicavel = d.valor > 0;
          const isSelecionado = d.iso === diaSelecionado;
          return (
            <button
              key={d.iso}
              type="button"
              disabled={!clicavel}
              className={`tendencia-bar-col ${isPeak ? 'peak' : ''} ${isSelecionado ? 'selecionado' : ''}`}
              onClick={() => onDayClick(d.iso)}
            >
              <span className="tendencia-bar-valor">{formatCompactBRL(d.valor)}</span>
              <div
                className={`tendencia-bar ${isPeak ? 'peak' : ''} ${i === hojeIdx ? 'hoje' : ''} ${d.valor === 0 ? 'vazio' : ''}`}
                style={{ height: barH }}
              />
            </button>
          );
        })}
      </div>
      <div className="tendencia-eixo">
        {data.map((d, i) => (
          <div key={d.iso} className={`tendencia-eixo-item ${i === melhorIdx ? 'melhor' : ''} ${d.iso === diaSelecionado ? 'selecionado' : ''}`}>
            <span className="tendencia-eixo-dia">{d.iso.slice(8, 10)}</span>
            <span className="tendencia-eixo-sem">{weekdayAbbrev(d.iso)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function KanbanCard({
  c, onEdit, onMove,
}: {
  c: EnrichedCliente;
  onEdit: (c: Cliente) => void;
  onMove: (id: string, status: StatusKey) => void;
}) {
  const s = STATUS[c.status] || STATUS.ATIVO;
  const isProspect = c.status === 'PROSPECT';
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const startRef = useRef({ x: 0, y: 0 });
  const movedRef = useRef(false);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    startRef.current = { x: e.clientX, y: e.clientY };
    movedRef.current = false;
    setDrag({ dx: 0, dy: 0 });
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!drag) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    if (Math.hypot(dx, dy) > 6) movedRef.current = true;
    setDrag({ dx, dy });
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!drag) return;
    if (movedRef.current) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const col = el?.closest('[data-kanban-col]') as HTMLElement | null;
      const novoStatus = col?.dataset.kanbanCol as StatusKey | undefined;
      if (novoStatus) onMove(c.id, novoStatus);
    } else {
      onEdit(c);
    }
    setDrag(null);
  }

  return (
    <div
      className={`kanban-card ${drag ? 'dragging' : ''}`}
      style={{ borderLeftColor: s.color, ...(drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : {}) }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
    >
      <div className="kanban-card-top">
        <div className="kanban-card-nome">{c.nome}{c.isVip && <Star size={11} className="vip-star" fill="#B8862B" />}</div>
        <span className="kanban-card-status" style={{ color: s.color }}>{s.label}</span>
      </div>
      <div className="kanban-card-produto">{c.produto || (isProspect ? 'Interesse não especificado' : 'Produto não informado')}</div>
      {!isProspect && !!c.valor_total && <div className="kanban-card-valor mono">{formatBRL(c.valor_total)}</div>}
    </div>
  );
}

function ClienteCard({
  c, onEdit, onDelete, onMarcarContato, onConverter, indicadorNome, selectionMode, selected, onToggleSelect,
  contato, onEnviarScript,
}: {
  c: EnrichedCliente;
  onEdit: (c: Cliente) => void;
  onDelete: (id: string) => void;
  onMarcarContato: (id: string) => void;
  onConverter: (c: Cliente) => void;
  indicadorNome: string | null;
  selectionMode: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  contato: ContatoResumo | undefined;
  onEnviarScript: (clienteId: string, assunto: string) => void;
}) {
  const s = STATUS[c.status] || STATUS.ATIVO;
  const isProspect = c.status === 'PROSPECT';
  const hasTermino = !!(c.data_compra && c.numero_parcelas);
  const parcelasEstimadas = hasTermino
    ? Math.min(Number(c.numero_parcelas), monthsElapsed(c.data_compra as string) + 1)
    : null;
  const progresso = hasTermino ? Math.min(100, Math.round(((parcelasEstimadas as number) / Number(c.numero_parcelas)) * 100)) : 0;
  const terminandoEmBreve = c.status !== 'QUITADO' && c.diasParaTermino !== null && c.diasParaTermino <= 30;
  const contatoPendente = c.proximo_contato ? daysUntil(parseDataLocal(c.proximo_contato)) <= 0 : false;
  const [waOpen, setWaOpen] = useState(false);
  const waBtnRef = useRef<HTMLButtonElement>(null);

  return (
    <div
      className={`card ${selectionMode ? 'card-selectable' : ''} ${selected ? 'card-selected' : ''}`}
      style={{ borderLeftColor: s.color }}
      onClick={selectionMode ? () => onToggleSelect(c.id) : undefined}
    >
      <div className="card-top">
        <div className="card-top-left">
          {selectionMode && (
            <input
              type="checkbox"
              className="card-checkbox"
              checked={selected}
              onChange={() => onToggleSelect(c.id)}
              onClick={e => e.stopPropagation()}
            />
          )}
          <div>
            <div className="card-nome">
              {c.nome}
              {c.isVip && <Star size={13} className="vip-star" fill="#B8862B" />}
            </div>
            <div className="card-produto">{c.produto || (isProspect ? 'Interesse ainda não especificado' : 'Produto não informado')}</div>
            <div className="card-meta-row">
              <Termometro t={c.temperatura} />
              {indicadorNome && <span className="ref-tag">indicado por {indicadorNome}</span>}
              {c.origem && <span className="ref-tag ref-tag-gold">{c.origem}</span>}
              {c.indicacoesFeitas > 0 && <span className="ref-tag ref-tag-gold"><Handshake size={11} /> {c.indicacoesFeitas} indicação{c.indicacoesFeitas > 1 ? 'ões' : ''}</span>}
              {contato && contato.count > 0 && (
                <span className="ref-tag">
                  <MessageCircle size={11} /> {contato.count}x contatado
                  <HelpTip
                    label="Últimos contatos"
                    text={contato.recentes.map(r => `${formatDateBR(r.data)} — ${r.assunto}`).join('\n')}
                  />
                </span>
              )}
            </div>
          </div>
        </div>
        <StampBadge statusKey={c.status} />
      </div>

      <div className="card-grid">
        {!isProspect && (
          <>
            <div className="card-field">
              <span className="mono-label">{c.forma_pagamento === 'A_VISTA' ? 'Pagamento' : 'Parcela'}</span>
              <span className="mono-val">
                {c.forma_pagamento === 'A_VISTA'
                  ? 'À vista'
                  : `${formatBRL(c.valor_parcela)}${c.numero_parcelas ? ` · ${c.numero_parcelas}x` : ''}`}
              </span>
            </div>
            <div className="card-field">
              <span className="mono-label">Compra</span>
              <span className="mono-val">{formatDateBR(c.data_compra)}</span>
            </div>
            <div className="card-field">
              <span className="mono-label">Término previsto</span>
              <span className="mono-val" style={terminandoEmBreve ? { color: '#B8862B', fontWeight: 700 } : {}}>
                {hasTermino && c.terminoDate ? c.terminoDate.toLocaleDateString('pt-BR') : '—'}
                {terminandoEmBreve && c.diasParaTermino !== null ? (c.diasParaTermino >= 0 ? ` · ${c.diasParaTermino}d` : ' · vencido') : ''}
              </span>
            </div>
            <div className="card-field">
              <span className="mono-label">Total</span>
              <span className="mono-val">{formatBRL(c.valor_total)}</span>
            </div>
            {!!c.valor_sinal && (
              <div className="card-field">
                <span className="mono-label">Sinal</span>
                <span className="mono-val">{formatBRL(c.valor_sinal)}</span>
              </div>
            )}
          </>
        )}
        {c.proximo_contato && (
          <div className="card-field">
            <span className="mono-label">Próximo contato</span>
            <span className="mono-val" style={contatoPendente ? { color: 'var(--gold)', fontWeight: 700 } : {}}>
              {formatDateBR(c.proximo_contato)}
            </span>
          </div>
        )}
      </div>

      {!isProspect && hasTermino && (
        <>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progresso}%`, background: s.color }} />
          </div>
          <div className="progress-label">~{parcelasEstimadas}/{c.numero_parcelas} parcelas (estimado)</div>
        </>
      )}

      {contatoPendente && (
        <div className="alert-row">
          <div className="alert-pill"><Clock size={13} strokeWidth={2.5} /> Contato de pós-venda pendente</div>
          <button className="mini-btn" onClick={e => { e.stopPropagation(); onMarcarContato(c.id); }}><Check size={12} /> Marcar feito</button>
        </div>
      )}

      {c.observacoes && <div className="card-obs">&quot;{c.observacoes}&quot;</div>}

      {isProspect && (
        <button
          type="button"
          className="btn-converter"
          onClick={e => { e.stopPropagation(); onConverter(c); }}
        >
          <ShoppingBag size={14} /> Converter em venda
        </button>
      )}

      <div className="card-actions" onClick={e => e.stopPropagation()}>
        {c.telefone && (
          <>
            <a className="icon-btn" href={`tel:${onlyDigits(c.telefone)}`} title="Ligar" aria-label="Ligar pro cliente"><Phone size={16} /></a>
            <div style={{ position: 'relative' }}>
              <button ref={waBtnRef} className="icon-btn wa" title="WhatsApp" aria-label="Abrir menu do WhatsApp" onClick={() => setWaOpen(o => !o)}><MessageCircle size={16} /></button>
              {waOpen && waBtnRef.current && (
                <WaMenu
                  c={c}
                  onClose={() => setWaOpen(false)}
                  anchorRect={waBtnRef.current.getBoundingClientRect()}
                  onEnviar={assunto => onEnviarScript(c.id, assunto)}
                />
              )}
            </div>
          </>
        )}
        <span className="tel-display">{c.telefone || 'sem telefone'}</span>
        <div className="spacer" />
        <button className="icon-btn" onClick={() => onEdit(c)} title="Editar" aria-label="Editar cliente"><Pencil size={16} /></button>
        <button className="icon-btn icon-btn-texto danger" onClick={() => onDelete(c.id)} title="Excluir" aria-label={`Excluir ${c.nome}`}>
          <Trash2 size={16} /> <span className="icon-btn-label">Excluir</span>
        </button>
      </div>
    </div>
  );
}

/* ---------------------------------- App ---------------------------------- */

export default function CarteiraApp({ userEmail, userNome }: { userEmail: string; userNome?: string }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [clients, setClients] = useState<Cliente[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusKey | 'TODOS'>('TODOS');
  const [origemLojaFiltro, setOrigemLojaFiltro] = useState(false);
  const [sortBy, setSortBy] = useState<'termino' | 'nome' | 'recente'>('termino');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<Cliente>(emptyForm);
  const [originalStatus, setOriginalStatus] = useState<StatusKey | null>(null);
  const [produtoDraft, setProdutoDraft] = useState('');
  const [produtoSuggestOpen, setProdutoSuggestOpen] = useState(false);
  const [origemNovaMode, setOrigemNovaMode] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [confirmExcluir, setConfirmExcluir] = useState<{ tipo: 'historico' | 'oferta' | 'interacao'; chave: string; label: string } | null>(null);
  const [excluindoConfirmado, setExcluindoConfirmado] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastHistory, setToastHistory] = useState<{ msg: string; hora: string }[]>([]);
  const [avisosOpen, setAvisosOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [metaMensal, setMetaMensal] = useState<number | null>(null);
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaInput, setMetaInput] = useState('');
  const [metaDetalhesOpen, setMetaDetalhesOpen] = useState(false);
  const [acaoDoDiaOpen, setAcaoDoDiaOpen] = useState(true);
  type ViewKey = 'home' | 'carteira' | 'ofertas' | 'loja' | 'relatorios' | 'incompletos' | 'assistente';
  const [view, setView] = useState<ViewKey>('home');
  const goView = useCallback((v: ViewKey) => { setView(v); if (typeof window !== 'undefined') window.scrollTo({ top: 0 }); }, []);
  const goHome = useCallback(() => goView('home'), [goView]);
  const VIEW_TITLES: Record<ViewKey, string> = { home: 'Início', carteira: 'Clientes', ofertas: 'Ofertas', loja: 'Listagem Loja', relatorios: 'Relatórios', incompletos: 'Cadastro incompleto', assistente: 'Parceira de Vendas' };
  const [oportunidadesExcluidas, setOportunidadesExcluidas] = useState<Set<string>>(new Set());
  const [interacoes, setInteracoes] = useState<Interacao[]>([]);
  const [interacoesResumo, setInteracoesResumo] = useState<{ cliente_id: string; nota: string; data: string }[]>([]);
  const [novaNota, setNovaNota] = useState('');
  const [metasCategoria, setMetasCategoria] = useState<Record<CategoriaProduto, number | null>>({ MOVEIS: null, TV: null, OUTROS: null });
  const [editingCategoria, setEditingCategoria] = useState<CategoriaProduto | null>(null);
  const [categoriaInput, setCategoriaInput] = useState('');
  const [relatorioOpen, setRelatorioOpen] = useState(false);
  const [relatorioMes, setRelatorioMes] = useState(() => monthKey(todayIso()));
  const [relatorioProdutoFiltro, setRelatorioProdutoFiltro] = useState('');
  const [relatorioMarcaFiltro, setRelatorioMarcaFiltro] = useState('');
  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [metaOpen, setMetaOpen] = useState(true);
  const [produtosOpen, setProdutosOpen] = useState(true);
  const [funilOpen, setFunilOpen] = useState(true);
  const [duplicadosOpen, setDuplicadosOpen] = useState(true);
  const [duplicadosIgnorados, setDuplicadosIgnorados] = useState<Set<string>>(new Set());
  const [confirmMerge, setConfirmMerge] = useState<{ prospect: Cliente; cliente: Cliente } | null>(null);
  const [incompletosOpen, setIncompletosOpen] = useState(true);
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [disparoOpen, setDisparoOpen] = useState(false);
  const [disparoClientes, setDisparoClientes] = useState<Cliente[]>([]);
  const [disparoIndex, setDisparoIndex] = useState(0);
  const [disparoScriptKey, setDisparoScriptKey] = useState('auto');
  const [disparoMsg, setDisparoMsg] = useState('');
  const [disparoEnviados, setDisparoEnviados] = useState<Set<string>>(new Set());
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [viewMode, setViewMode] = useState<'lista' | 'kanban'>('lista');
  const [jarbasOpen, setJarbasOpen] = useState(false);
  const [jarbasMessages, setJarbasMessages] = useState<{ role: 'user' | 'assistant'; content: string; acao?: { tipo: string; detalhe: string } }[]>([]);
  const [jarbasInput, setJarbasInput] = useState('');
  const [jarbasLoading, setJarbasLoading] = useState(false);
  const [lembretesDevidos, setLembretesDevidos] = useState<Lembrete[]>([]);
  const [salvandoLembreteIdx, setSalvandoLembreteIdx] = useState<number | null>(null);
  const [lembreteDataHoraInput, setLembreteDataHoraInput] = useState('');
  const [ofertas, setOfertas] = useState<Oferta[]>([]);
  const [ofertasOpen, setOfertasOpen] = useState(false);
  const [listagemLojaOpen, setListagemLojaOpen] = useState(false);
  const [importLojaTexto, setImportLojaTexto] = useState('');
  const [importandoLoja, setImportandoLoja] = useState(false);
  const [vendasHistoricoMensal, setVendasHistoricoMensal] = useState<VendaHistoricoMensal[]>([]);
  const [historicoMensalOpen, setHistoricoMensalOpen] = useState(false);
  const [editandoMesHistorico, setEditandoMesHistorico] = useState<string | null>(null);
  const [mesHistoricoInput, setMesHistoricoInput] = useState('');
  const [valorHistoricoInput, setValorHistoricoInput] = useState('');
  const [salvandoHistoricoMensal, setSalvandoHistoricoMensal] = useState(false);
  const [novaOfertaProduto, setNovaOfertaProduto] = useState('');
  const [novaOfertaLink, setNovaOfertaLink] = useState('');
  const [novaOfertaObs, setNovaOfertaObs] = useState('');
  const [novaOfertaImagem, setNovaOfertaImagem] = useState<File | null>(null);
  const [enviandoOferta, setEnviandoOferta] = useState(false);
  const [analisandoImagemOferta, setAnalisandoImagemOferta] = useState(false);
  const [ofertaClienteEscolhido, setOfertaClienteEscolhido] = useState<Record<string, string>>({});
  const [ofertaExpandida, setOfertaExpandida] = useState<string | null>(null);
  const [editandoOfertaId, setEditandoOfertaId] = useState<string | null>(null);
  const [editOfertaProduto, setEditOfertaProduto] = useState('');
  const [editOfertaLink, setEditOfertaLink] = useState('');
  const [editOfertaObs, setEditOfertaObs] = useState('');
  const [editOfertaImagem, setEditOfertaImagem] = useState<File | null>(null);

  const algumModalAberto = formOpen || !!confirmDelete || relatorioOpen || jarbasOpen || !!confirmMerge;
  useEffect(() => {
    if (!algumModalAberto) return;
    const overflowOriginal = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflowOriginal; };
  }, [algumModalAberto]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
    setPushSupported(true);
    navigator.serviceWorker.register('/sw.js').then(reg => {
      reg.pushManager.getSubscription().then(sub => setPushSubscribed(!!sub));
    }).catch(() => {});
  }, []);

  useEffect(() => {
    setIsOffline(!navigator.onLine);
    const aoFicarOnline = () => setIsOffline(false);
    const aoFicarOffline = () => setIsOffline(true);
    window.addEventListener('online', aoFicarOnline);
    window.addEventListener('offline', aoFicarOffline);
    return () => {
      window.removeEventListener('online', aoFicarOnline);
      window.removeEventListener('offline', aoFicarOffline);
    };
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem('cem-meta-open');
    if (saved !== null) setMetaOpen(saved === '1');
    const savedProdutos = localStorage.getItem('cem-produtos-open');
    if (savedProdutos !== null) setProdutosOpen(savedProdutos === '1');
    const savedFunil = localStorage.getItem('cem-funil-open');
    if (savedFunil !== null) setFunilOpen(savedFunil === '1');
    const savedDuplicados = localStorage.getItem('cem-duplicados-open');
    if (savedDuplicados !== null) setDuplicadosOpen(savedDuplicados === '1');
    const domTheme = document.documentElement.getAttribute('data-theme');
    if (domTheme === 'dark' || domTheme === 'light') setTheme(domTheme);
    const savedView = localStorage.getItem('cem-view-mode');
    if (savedView === 'lista' || savedView === 'kanban') setViewMode(savedView);
  }, []);
  useEffect(() => {
    localStorage.setItem('cem-view-mode', viewMode);
  }, [viewMode]);
  useEffect(() => {
    localStorage.setItem('cem-meta-open', metaOpen ? '1' : '0');
  }, [metaOpen]);
  useEffect(() => {
    localStorage.setItem('cem-produtos-open', produtosOpen ? '1' : '0');
  }, [produtosOpen]);
  useEffect(() => {
    localStorage.setItem('cem-funil-open', funilOpen ? '1' : '0');
  }, [funilOpen]);
  useEffect(() => {
    localStorage.setItem('cem-duplicados-open', duplicadosOpen ? '1' : '0');
  }, [duplicadosOpen]);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('cem-theme', next);
  }

  function toggleSelectionMode() {
    setSelectionMode(m => !m);
    setSelectedIds(new Set());
  }
  function toggleSelected(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  async function handleMarcarContatoLote() {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    const { error } = await supabase.from('clientes').update({ ultimo_contato: todayIso(), proximo_contato: null }).in('id', ids);
    if (error) { showToast('Erro ao atualizar em lote'); return; }
    showToast(`${ids.length} cliente${ids.length > 1 ? 's' : ''} atualizado${ids.length > 1 ? 's' : ''} 👍`);
    setSelectedIds(new Set());
    setSelectionMode(false);
    loadClients({ silent: true });
  }

  function abrirDisparoMassa() {
    const alvo = filtered.filter(c => selectedIds.has(c.id));
    if (alvo.length === 0) { showToast('Selecione pelo menos um cliente'); return; }
    setDisparoClientes(alvo);
    setDisparoIndex(0);
    setDisparoScriptKey('auto');
    setDisparoEnviados(new Set());
    setDisparoOpen(true);
  }

  function fecharDisparoMassa() {
    setDisparoOpen(false);
    if (disparoEnviados.size > 0) {
      loadClients({ silent: true });
      setSelectedIds(new Set());
      setSelectionMode(false);
    }
  }

  async function handleDisparoEnviar() {
    const c = disparoClientes[disparoIndex];
    if (!c) return;
    const script = disparoScriptKey === 'auto' ? scriptAutoPara(c) : (DISPARO_SCRIPT_BY_KEY[disparoScriptKey] || scriptAutoPara(c));
    window.open(waLinkWithText(c.telefone, disparoMsg), '_blank', 'noopener,noreferrer');
    setDisparoEnviados(prev => new Set(prev).add(c.id));
    await handleRegistrarContatoWhatsApp(c.id, script.label);
    setDisparoIndex(i => i + 1);
  }

  useEffect(() => {
    if (!disparoOpen) return;
    const c = disparoClientes[disparoIndex];
    if (!c) return;
    const script = disparoScriptKey === 'auto' ? scriptAutoPara(c) : (DISPARO_SCRIPT_BY_KEY[disparoScriptKey] || scriptAutoPara(c));
    setDisparoMsg(script.build(c.nome, c.produto));
  }, [disparoOpen, disparoIndex, disparoScriptKey, disparoClientes]);

  async function handleAtivarNotificacoes() {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') { showToast('Permissão de notificação negada'); return; }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!),
      });
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub),
      });
      setPushSubscribed(true);
      showToast('Notificações ativadas!');
    } catch {
      showToast('Não consegui ativar as notificações');
    }
  }

  const loadClients = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    const { data, error } = await supabase.from('clientes').select('*').order('criado_em', { ascending: false });
    if (error) setErrorMsg('Não consegui carregar sua carteira. Recarrega a página.');
    else setClients(data as Cliente[]);
    if (!opts?.silent) setLoading(false);
  }, [supabase]);

  async function handleImportarListaLoja() {
    const linhas = importLojaTexto.split('\n').map(l => l.trim()).filter(Boolean);
    if (linhas.length === 0) { showToast('Cola pelo menos uma linha antes de importar'); return; }
    const registros = linhas.map(linha => {
      const partes = linha.split(';').map(p => p.trim());
      const nome = partes[0] || '';
      const telefone = partes[1] || '';
      const observacoes = partes.slice(2).filter(Boolean).join(' · ') || null;
      return { nome, telefone, status: 'PROSPECT' as const, observacoes, origem: 'Indicado pela loja' };
    }).filter(r => r.nome && r.telefone);
    if (registros.length === 0) { showToast('Nenhuma linha válida — usa nome;telefone;observação'); return; }
    setImportandoLoja(true);
    const { error } = await supabase.from('clientes').insert(registros);
    setImportandoLoja(false);
    if (error) { showToast('Não consegui importar a lista'); return; }
    setImportLojaTexto('');
    showToast(`${registros.length} lead(s) importado(s) como prospect`);
    loadClients();
  }

  const loadVendasHistoricoMensal = useCallback(async () => {
    const { data } = await supabase.from('vendas_historico_mensal').select('*').order('mes', { ascending: false });
    if (data) setVendasHistoricoMensal(data as VendaHistoricoMensal[]);
  }, [supabase]);
  useEffect(() => { loadVendasHistoricoMensal(); }, [loadVendasHistoricoMensal]);

  function handleStartEditHistoricoMensal(mes: string, valorAtual?: number) {
    setEditandoMesHistorico(mes || 'novo');
    setMesHistoricoInput(mes);
    setValorHistoricoInput(valorAtual ? String(valorAtual) : '');
  }

  async function handleSalvarHistoricoMensal() {
    if (!/^\d{4}-\d{2}$/.test(mesHistoricoInput)) { showToast('Mês inválido — usa o formato AAAA-MM'); return; }
    const valor = parseFloat(valorHistoricoInput.replace(/\./g, '').replace(',', '.'));
    if (!valor || valor <= 0) { showToast('Digita um valor válido'); return; }
    setSalvandoHistoricoMensal(true);
    const { error } = await supabase.from('vendas_historico_mensal').upsert(
      { mes: mesHistoricoInput, valor_total: valor, observacoes: 'Ajustado manualmente' },
      { onConflict: 'user_id,mes' }
    );
    setSalvandoHistoricoMensal(false);
    if (error) { showToast('Não consegui salvar'); return; }
    setEditandoMesHistorico(null);
    loadVendasHistoricoMensal();
  }

  async function handleExcluirHistoricoMensal(mes: string) {
    const { error } = await supabase.from('vendas_historico_mensal').delete().eq('mes', mes);
    if (error) { showToast('Não consegui excluir'); return; }
    setVendasHistoricoMensal(prev => prev.filter(v => v.mes !== mes));
  }

  const loadConfig = useCallback(async () => {
    const { data } = await supabase.from('configuracoes').select('meta_mensal, meta_moveis, meta_tv, meta_outros').maybeSingle();
    if (data) {
      setMetaMensal(data.meta_mensal);
      setMetasCategoria({ MOVEIS: data.meta_moveis, TV: data.meta_tv, OUTROS: data.meta_outros });
    }
  }, [supabase]);

  const loadJarbasMessages = useCallback(async () => {
    const { data } = await supabase
      .from('jarbas_mensagens')
      .select('role, content')
      .order('criado_em', { ascending: true })
      .limit(200);
    if (data) setJarbasMessages(data as { role: 'user' | 'assistant'; content: string }[]);
  }, [supabase]);

  const loadLembretesDevidos = useCallback(async () => {
    const { data } = await supabase
      .from('lembretes')
      .select('*')
      .eq('cumprido', false)
      .lte('data_hora', new Date().toISOString())
      .order('data_hora', { ascending: true });
    if (data) setLembretesDevidos(data as Lembrete[]);
  }, [supabase]);

  const loadOfertas = useCallback(async () => {
    const { data } = await supabase.from('ofertas').select('*').order('criado_em', { ascending: false });
    if (data) setOfertas(data as Oferta[]);
  }, [supabase]);
  useEffect(() => { loadOfertas(); }, [loadOfertas]);

  async function uploadOfertaImagem(file: File): Promise<string | null> {
    const ext = file.name.split('.').pop() || 'jpg';
    const path = `${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from('ofertas').upload(path, file);
    if (error) { showToast('Não consegui enviar a imagem'); return null; }
    return supabase.storage.from('ofertas').getPublicUrl(path).data.publicUrl;
  }

  function blobParaBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  // Funções serverless da Vercel rejeitam corpo de requisição acima de 4,5MB — uma foto de
  // arte promocional em tamanho original + base64 (que aumenta ~33% o tamanho) estoura isso
  // fácil. Reduz a imagem antes de mandar pra IA (o arquivo original, sem compressão, continua
  // sendo o que é salvo de verdade na oferta).
  async function comprimirImagemParaAnalise(file: File): Promise<{ base64: string; mimeType: string }> {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1600;
    const escala = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * escala));
    const h = Math.max(1, Math.round(bitmap.height * escala));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { base64: await blobParaBase64(file), mimeType: file.type };
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob) return { base64: await blobParaBase64(file), mimeType: file.type };
    return { base64: await blobParaBase64(blob), mimeType: 'image/jpeg' };
  }

  async function handleNovaOfertaImagem(file: File | null) {
    setNovaOfertaImagem(file);
    if (!file || (novaOfertaProduto.trim() && novaOfertaObs.trim())) return;
    setAnalisandoImagemOferta(true);
    try {
      const { base64: imagemBase64, mimeType } = await comprimirImagemParaAnalise(file);
      const res = await fetch('/api/ofertas/analisar-imagem', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ imagemBase64, mimeType }),
      });
      const data = await res.json();
      if (!res.ok || data?.error) {
        console.error('Análise de oferta falhou', res.status, data);
        showToast(data?.error || 'Não consegui ler a imagem — preenche o produto na mão');
        return;
      }
      if (data?.produto && !novaOfertaProduto.trim()) setNovaOfertaProduto(data.produto);
      if (data?.observacoes && !novaOfertaObs.trim()) setNovaOfertaObs(data.observacoes);
      if (!data?.produto && !data?.observacoes) showToast('Não identifiquei o produto na imagem — preenche na mão');
    } catch (err) {
      console.error('Análise de oferta falhou', err);
      showToast('Não consegui ler a imagem — preenche o produto na mão');
    } finally {
      setAnalisandoImagemOferta(false);
    }
  }

  async function handleAddOferta() {
    if (!novaOfertaProduto.trim() || (!novaOfertaLink.trim() && !novaOfertaImagem)) {
      showToast('Preenche o produto e o link ou a arte'); return;
    }
    setEnviandoOferta(true);
    const imagemUrl = novaOfertaImagem ? await uploadOfertaImagem(novaOfertaImagem) : null;
    if (novaOfertaImagem && !imagemUrl) { setEnviandoOferta(false); return; }
    const { error } = await supabase.from('ofertas').insert({
      produto: novaOfertaProduto.trim(),
      link: novaOfertaLink.trim() || null,
      imagem_url: imagemUrl,
      observacoes: novaOfertaObs.trim() || null,
    });
    setEnviandoOferta(false);
    if (error) { showToast('Não consegui salvar a oferta'); return; }
    setNovaOfertaProduto(''); setNovaOfertaLink(''); setNovaOfertaObs(''); setNovaOfertaImagem(null);
    showToast('Oferta adicionada');
    loadOfertas();
  }

  async function handleDeleteOferta(id: string) {
    const { error } = await supabase.from('ofertas').delete().eq('id', id);
    if (error) { showToast('Erro ao excluir oferta'); return; }
    setOfertas(prev => prev.filter(o => o.id !== id));
  }

  function handleStartEditOferta(oferta: Oferta) {
    setEditandoOfertaId(oferta.id);
    setEditOfertaProduto(oferta.produto);
    setEditOfertaLink(oferta.link || '');
    setEditOfertaObs(oferta.observacoes || '');
    setEditOfertaImagem(null);
  }

  function handleCancelEditOferta() {
    setEditandoOfertaId(null);
  }

  async function handleSaveEditOferta(id: string, imagemAtual: string | null) {
    if (!editOfertaProduto.trim() || (!editOfertaLink.trim() && !imagemAtual && !editOfertaImagem)) {
      showToast('Preenche o produto e o link ou a arte'); return;
    }
    setEnviandoOferta(true);
    const imagemUrl = editOfertaImagem ? await uploadOfertaImagem(editOfertaImagem) : imagemAtual;
    if (editOfertaImagem && !imagemUrl) { setEnviandoOferta(false); return; }
    const { error } = await supabase.from('ofertas').update({
      produto: editOfertaProduto.trim(),
      link: editOfertaLink.trim() || null,
      imagem_url: imagemUrl,
      observacoes: editOfertaObs.trim() || null,
    }).eq('id', id);
    setEnviandoOferta(false);
    if (error) { showToast('Não consegui salvar a oferta'); return; }
    setEditandoOfertaId(null);
    loadOfertas();
  }

  function clientesCompativeisComOferta(produtoOferta: string): Cliente[] {
    const alvo = normalizeText(produtoOferta);
    return clients.filter(c => {
      const itens = splitProdutos(c.produto);
      return itens.some(item => {
        const t = normalizeText(item);
        return t.includes(alvo) || alvo.includes(t);
      });
    });
  }

  async function baixarImagemOferta(oferta: Oferta) {
    if (!oferta.imagem_url) return;
    try {
      const res = await fetch(oferta.imagem_url);
      const blob = await res.blob();
      const ext = (oferta.imagem_url.split('.').pop() || 'jpg').split('?')[0];
      const base = normalizeText(oferta.produto).replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'oferta';
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${base}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      showToast('Não consegui baixar a imagem');
    }
  }

  function enviarOfertaWhatsApp(oferta: Oferta, cliente: Cliente) {
    // nunca manda o link cru do Storage no texto — pra um cliente, uma URL de
    // supabase.co sem contexto parece golpe. Se não tem link do Instagram, o
    // vendedor anexa a foto na mão (a miniatura já abre em tamanho real pra salvar).
    const abertura = oferta.link
      ? `Oi ${cliente.nome}! Vi essa oferta e lembrei de você: ${oferta.link}`
      : `Oi ${cliente.nome}! Separei uma oferta que combina com você, já te mando a foto:`;
    const texto = `${abertura}${oferta.observacoes ? `\n${oferta.observacoes}` : ''}\n\nQuer que eu reserve?`;
    window.open(waLinkWithText(cliente.telefone, texto), '_blank');
  }

  useEffect(() => {
    loadClients(); loadConfig(); loadJarbasMessages(); loadLembretesDevidos();
  }, [loadClients, loadConfig, loadJarbasMessages, loadLembretesDevidos]);

  async function handleSalvarLembrete(texto: string) {
    if (!lembreteDataHoraInput) { showToast('Escolhe uma data e hora'); return; }
    const { error } = await supabase.from('lembretes').insert({
      texto,
      data_hora: new Date(lembreteDataHoraInput).toISOString(),
    });
    if (error) { showToast('Não consegui salvar o lembrete'); return; }
    showToast('Lembrete salvo 👍');
    setSalvandoLembreteIdx(null);
    setLembreteDataHoraInput('');
    loadLembretesDevidos();
  }

  async function handleConcluirLembrete(id: string) {
    const { error } = await supabase.from('lembretes').update({ cumprido: true }).eq('id', id);
    if (error) { showToast('Erro ao atualizar lembrete'); return; }
    setLembretesDevidos(prev => prev.filter(l => l.id !== id));
  }

  useEffect(() => {
    if (!localStorage.getItem('cem-tour-visto')) setTourOpen(true);
  }, []);
  function fecharTour() {
    localStorage.setItem('cem-tour-visto', '1');
    setTourOpen(false);
  }

  useEffect(() => {
    if (!avisosOpen) return;
    function fechar() { setAvisosOpen(false); }
    document.addEventListener('click', fechar);
    return () => document.removeEventListener('click', fechar);
  }, [avisosOpen]);

  function showToast(msg: string) {
    setToast(msg);
    setToastHistory(prev => [{ msg, hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }, ...prev].slice(0, 5));
    setTimeout(() => setToast(null), 2400);
  }

  async function loadInteracoes(clienteId: string) {
    const { data } = await supabase
      .from('interacoes')
      .select('*')
      .eq('cliente_id', clienteId)
      .order('data', { ascending: false })
      .order('criado_em', { ascending: false });
    setInteracoes((data as Interacao[]) ?? []);
  }

  // resumo leve (todos os clientes, só o essencial) pra mostrar "quantas vezes já contatei"
  // no card da lista sem precisar abrir cada cliente
  const loadInteracoesResumo = useCallback(async () => {
    const { data } = await supabase
      .from('interacoes')
      .select('cliente_id, nota, data')
      .order('data', { ascending: false })
      .order('criado_em', { ascending: false });
    setInteracoesResumo(data ?? []);
  }, [supabase]);
  useEffect(() => { loadInteracoesResumo(); }, [loadInteracoesResumo]);

  const contatosPorCliente = useMemo(() => {
    const map = new Map<string, ContatoResumo>();
    interacoesResumo.forEach(i => {
      const atual = map.get(i.cliente_id) || { count: 0, recentes: [] };
      atual.count += 1;
      if (atual.recentes.length < 3) atual.recentes.push({ data: i.data, assunto: i.nota });
      map.set(i.cliente_id, atual);
    });
    return map;
  }, [interacoesResumo]);

  /** registra um contato feito por WhatsApp (clique num script de mensagem) como uma
   * interação — assim dá pra contar quantas vezes e sobre qual assunto já se falou com
   * cada cliente, sem depender de anotação manual. */
  async function handleRegistrarContatoWhatsApp(clienteId: string, assunto: string) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('interacoes').insert({
      cliente_id: clienteId, user_id: user.id, nota: `WhatsApp: ${assunto}`, data: todayIso(),
    });
    await supabase.from('clientes').update({ ultimo_contato: todayIso() }).eq('id', clienteId);
    loadInteracoesResumo();
    if (form.id === clienteId) loadInteracoes(clienteId);
    loadClients({ silent: true });
  }

  function openAdd(status: StatusKey = 'ATIVO') {
    setForm({ ...emptyForm, id: '', status, data_compra: status === 'PROSPECT' ? null : emptyForm.data_compra });
    setOriginalStatus(null);
    setInteracoes([]); setNovaNota(''); setProdutoDraft(''); setOrigemNovaMode(false); setFormOpen(true);
  }
  function openEdit(c: Cliente) {
    setForm(c); setOriginalStatus(c.status);
    setNovaNota(''); setProdutoDraft(''); setOrigemNovaMode(false); loadInteracoes(c.id); setFormOpen(true);
  }
  function openConverter(c: Cliente) {
    setForm({ ...c, status: 'ATIVO', data_compra: todayIso() });
    setOriginalStatus(c.status);
    setNovaNota(''); setProdutoDraft(''); setOrigemNovaMode(false); loadInteracoes(c.id); setFormOpen(true);
  }

  async function handleAddInteracao() {
    if (!novaNota.trim() || !form.id) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { showToast('Não consegui salvar'); return; }
    const { error } = await supabase.from('interacoes').insert({
      cliente_id: form.id, user_id: user.id, nota: novaNota.trim(), data: todayIso(),
    });
    if (error) { showToast('Não consegui salvar a anotação'); return; }
    await supabase.from('clientes').update({ ultimo_contato: todayIso() }).eq('id', form.id);
    setNovaNota('');
    loadInteracoes(form.id);
    loadInteracoesResumo();
    loadClients({ silent: true });
  }

  async function handleDeleteInteracao(id: string) {
    const { error } = await supabase.from('interacoes').delete().eq('id', id);
    if (error) { showToast('Não consegui excluir'); return; }
    setInteracoes(prev => prev.filter(i => i.id !== id));
    loadInteracoesResumo();
  }

  async function confirmarExclusaoGenerica() {
    if (!confirmExcluir) return;
    setExcluindoConfirmado(true);
    const { tipo, chave } = confirmExcluir;
    if (tipo === 'historico') await handleExcluirHistoricoMensal(chave);
    else if (tipo === 'oferta') await handleDeleteOferta(chave);
    else if (tipo === 'interacao') await handleDeleteInteracao(chave);
    setExcluindoConfirmado(false);
    setConfirmExcluir(null);
  }

  function handleExportarDadosCliente() {
    if (!form.id) return;
    const dados = {
      exportado_em: new Date().toISOString(),
      cliente: form,
      historico_de_interacoes: interacoes,
    };
    const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dados-${(form.nome || 'cliente').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Dados exportados');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.nome.trim()) { showToast('Preenche pelo menos o nome'); return; }
    const num = (v: unknown) => (v === null || v === undefined || v === '') ? null : Number(v);
    const aVista = form.forma_pagamento === 'A_VISTA';
    const isProspect = form.status === 'PROSPECT';
    // detecta automaticamente a conversão de prospect pra venda (não depende de ação manual):
    // se o registro estava como PROSPECT antes de abrir e o status mudou pra outro, carimba hoje
    const conversaoAgora = originalStatus === 'PROSPECT' && !isProspect;
    const payload = {
      nome: form.nome,
      telefone: form.telefone || null,
      produto: form.produto || null,
      forma_pagamento: form.forma_pagamento,
      valor_total: isProspect ? null : num(form.valor_total),
      valor_sinal: (isProspect || aVista) ? null : num(form.valor_sinal),
      valor_parcela: (isProspect || aVista) ? null : num(form.valor_parcela),
      numero_parcelas: (isProspect || aVista) ? null : num(form.numero_parcelas),
      data_compra: isProspect ? null : (form.data_compra || null),
      dia_vencimento: (isProspect || aVista) ? null : num(form.dia_vencimento),
      status: form.status,
      observacoes: form.observacoes || null,
      proximo_contato: form.proximo_contato || null,
      data_nascimento: form.data_nascimento || null,
      indicado_por: form.indicado_por || null,
      origem: form.origem || null,
      data_conversao: conversaoAgora ? todayIso() : (form.data_conversao ?? null),
    };

    if (form.id) {
      const { error } = await supabase.from('clientes').update(payload).eq('id', form.id);
      if (error) { showToast('Erro ao salvar. Tenta de novo.'); return; }
      showToast('Cliente atualizado');
    } else {
      const { error } = await supabase.from('clientes').insert({ ...payload, ultimo_contato: todayIso() });
      if (error) { showToast('Erro ao salvar. Tenta de novo.'); return; }
      showToast('Cliente adicionado à carteira');
    }
    setFormOpen(false);
    loadClients({ silent: true });
  }

  async function handleDelete(id: string) {
    const { error } = await supabase.from('clientes').delete().eq('id', id);
    setConfirmDelete(null);
    if (error) { showToast('Erro ao excluir'); return; }
    showToast('Cliente removido');
    loadClients({ silent: true });
  }

  async function handleMergeDuplicado(prospect: Cliente, cliente: Cliente) {
    const backfill: Partial<Cliente> = {};
    if (!cliente.indicado_por && prospect.indicado_por) backfill.indicado_por = prospect.indicado_por;
    if (!cliente.observacoes && prospect.observacoes) backfill.observacoes = prospect.observacoes;
    if (!cliente.data_nascimento && prospect.data_nascimento) backfill.data_nascimento = prospect.data_nascimento;
    if (!cliente.origem && prospect.origem) backfill.origem = prospect.origem;
    // sem isso o cliente nunca contaria como "convertido" nas métricas de funil/Jarbas,
    // mesmo depois de remover o prospect duplicado
    if (!cliente.data_conversao) backfill.data_conversao = cliente.data_compra || todayIso();
    // preserva a data real do primeiro contato (quando virou prospect), senão o ciclo médio de
    // conversão fica artificialmente curto (contaria a partir da data do cadastro manual do cliente)
    if (prospect.criado_em && (!cliente.criado_em || prospect.criado_em < cliente.criado_em)) {
      backfill.criado_em = prospect.criado_em;
    }

    if (Object.keys(backfill).length > 0) {
      const { error } = await supabase.from('clientes').update(backfill).eq('id', cliente.id);
      if (error) { showToast('Erro ao unificar dados'); return; }
    }
    // move as anotações do prospect pro cliente antes de excluir, senão elas somem junto (cascade)
    await supabase.from('interacoes').update({ cliente_id: cliente.id }).eq('cliente_id', prospect.id);
    const { error: delError } = await supabase.from('clientes').delete().eq('id', prospect.id);
    if (delError) { showToast('Erro ao remover o prospect duplicado'); return; }
    showToast(`${prospect.nome} unificado com ${cliente.nome}`);
    setConfirmMerge(null);
    loadClients({ silent: true });
  }

  async function handleMarcarContato(id: string) {
    const { error } = await supabase.from('clientes').update({ ultimo_contato: todayIso(), proximo_contato: null }).eq('id', id);
    if (error) { showToast('Erro ao atualizar'); return; }
    showToast('Contato registrado 👍');
    loadClients({ silent: true });
  }

  async function handleKanbanMove(id: string, novoStatus: StatusKey) {
    const cliente = clients.find(c => c.id === id);
    if (!cliente || cliente.status === novoStatus) return;
    const wasProspect = cliente.status === 'PROSPECT';
    const update: { status: StatusKey; data_conversao?: string; data_compra?: string } = { status: novoStatus };
    if (wasProspect && novoStatus !== 'PROSPECT') {
      update.data_conversao = cliente.data_conversao ?? todayIso();
      if (!cliente.data_compra) update.data_compra = todayIso();
    }
    const { error } = await supabase.from('clientes').update(update).eq('id', id);
    if (error) { showToast('Erro ao mover cliente'); return; }
    showToast(`${cliente.nome} → ${STATUS[novoStatus].label}`);
    loadClients({ silent: true });
  }

  // abre a conversa puxando assunto sozinho na primeira vez que o Felipe usa o Jarbas
  // (sem histórico nenhum salvo) — em vez de esperar ele digitar a primeira pergunta
  useEffect(() => {
    if (!jarbasOpen || jarbasMessages.length > 0 || jarbasLoading) return;
    (async () => {
      setJarbasLoading(true);
      try {
        const res = await fetch('/api/jarbas', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ abertura: true }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.reply) {
          setJarbasMessages([{ role: 'assistant', content: data.reply }]);
          void supabase.from('jarbas_mensagens').insert({ role: 'assistant', content: data.reply });
        }
      } catch {
        // silencioso — se falhar, só fica o texto de ajuda estático de sempre
      } finally {
        setJarbasLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jarbasOpen]);

  async function sendJarbasMessage() {
    const texto = jarbasInput.trim();
    if (!texto || jarbasLoading) return;
    const historico = [...jarbasMessages, { role: 'user' as const, content: texto }];
    setJarbasMessages(historico);
    setJarbasInput('');
    setJarbasLoading(true);
    void supabase.from('jarbas_mensagens').insert({ role: 'user', content: texto });

    // Manda só as últimas mensagens pro modelo (o histórico completo fica salvo no banco
    // e é recarregado ao abrir o app — não precisa virar contexto infinito a cada chamada).
    try {
      const res = await fetch('/api/jarbas', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: historico.slice(-30) }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.reply) {
        setJarbasMessages(prev => [...prev, { role: 'assistant', content: data.reply, acao: data.acao }]);
        void supabase.from('jarbas_mensagens').insert({ role: 'assistant', content: data.reply });
        if (data.acao?.tipo === 'lembrete') loadLembretesDevidos();
        if (data.acao?.tipo === 'contato') loadClients({ silent: true });
      } else {
        setJarbasMessages(prev => [...prev, { role: 'assistant', content: data?.error || 'Não consegui falar com a IA agora — tenta de novo em instantes.' }]);
      }
    } catch {
      setJarbasMessages(prev => [...prev, { role: 'assistant', content: 'Não consegui me conectar com o Jarbas — confere sua internet e tenta de novo.' }]);
    } finally {
      setJarbasLoading(false);
    }
  }

  async function handleSaveMeta() {
    const val = parseFloat(metaInput.replace(',', '.'));
    if (isNaN(val)) { setEditingMeta(false); return; }
    setMetaMensal(val);
    setEditingMeta(false);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { showToast('Não consegui salvar a meta'); return; }
    const { error } = await supabase
      .from('configuracoes')
      .upsert({ user_id: user.id, meta_mensal: val }, { onConflict: 'user_id' });
    if (error) showToast('Não consegui salvar a meta');
  }

  async function handleSaveMetaCategoria(cat: CategoriaProduto) {
    const val = parseFloat(categoriaInput.replace(',', '.'));
    setEditingCategoria(null);
    if (isNaN(val)) return;
    setMetasCategoria(prev => ({ ...prev, [cat]: val }));
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { showToast('Não consegui salvar a meta'); return; }
    const coluna = cat === 'MOVEIS' ? 'meta_moveis' : cat === 'TV' ? 'meta_tv' : 'meta_outros';
    const { error } = await supabase
      .from('configuracoes')
      .upsert({ user_id: user.id, [coluna]: val }, { onConflict: 'user_id' });
    if (error) showToast('Não consegui salvar a meta');
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  function exportCsv() {
    const headers = ['Nome','Telefone','Produto','Forma Pagamento','Valor Total','Sinal','Valor Parcela','Numero Parcelas','Data Compra','Termino Previsto','Status','Proximo Contato','Ultimo Contato','Observacoes'];
    const rows = enriched.map(c => [
      c.nome, c.telefone, c.produto || '', FORMA_PAGAMENTO[c.forma_pagamento]?.label || c.forma_pagamento,
      c.valor_total ?? '', c.valor_sinal ?? '', c.valor_parcela ?? '', c.numero_parcelas ?? '',
      formatDateBR(c.data_compra), c.terminoDate ? c.terminoDate.toLocaleDateString('pt-BR') : '',
      STATUS[c.status]?.label || c.status, formatDateBR(c.proximo_contato), formatDateBR(c.ultimo_contato),
      (c.observacoes || '').replace(/\n/g, ' '),
    ]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `carteira-clientes-${todayIso()}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  const enriched: EnrichedCliente[] = useMemo(() => {
    const valores = clients.map(c => c.valor_total).filter((v): v is number => typeof v === 'number' && v > 0).sort((a, b) => b - a);
    const vipThreshold = valores.length >= 5 ? valores[Math.max(0, Math.floor(valores.length * 0.2) - 1)] : Infinity;

    return clients.map(c => {
      let terminoDate: Date | null = null, diasParaTermino: number | null = null;
      if (c.data_compra && c.numero_parcelas) {
        terminoDate = addMonths(c.data_compra, c.numero_parcelas);
        diasParaTermino = daysUntil(terminoDate);
      }
      const diasParaAniversario = daysUntilBirthday(c.data_nascimento);
      const baseContato = c.ultimo_contato || c.data_compra || c.criado_em?.slice(0, 10) || null;
      const diasDesdeContato = baseContato ? daysSince(baseContato) : null;
      let temperatura: 'quente' | 'morno' | 'frio' = 'morno';
      if (diasDesdeContato !== null) {
        if (diasDesdeContato <= 15) temperatura = 'quente';
        else if (diasDesdeContato <= 45) temperatura = 'morno';
        else temperatura = 'frio';
      }
      const isVip = typeof c.valor_total === 'number' && c.valor_total >= vipThreshold && valores.length >= 5;
      const indicacoesFeitas = clients.filter(o => o.indicado_por === c.id).length;
      return { ...c, terminoDate, diasParaTermino, diasParaAniversario, diasDesdeContato, temperatura, isVip, indicacoesFeitas };
    });
  }, [clients]);

  const clienteById = useMemo(() => {
    const map = new Map<string, EnrichedCliente>();
    enriched.forEach(c => map.set(c.id, c));
    return map;
  }, [enriched]);

  // Lista da Parceira de Vendas: contatos FRIOS, sem VIP e sem atraso (baixo risco),
  // curta (até 15) pra ela começar sem poder queimar cliente bom.
  const listaAssistente: EnrichedCliente[] = useMemo(() =>
    enriched
      .filter(c => c.temperatura === 'frio' && !c.isVip && c.status !== 'ATRASADO' && !!c.telefone)
      .sort((a, b) => (b.diasDesdeContato ?? 0) - (a.diasDesdeContato ?? 0))
      .slice(0, 15),
  [enriched]);

  // Parceira de Vendas tem duas listas: aquecimento/Prime e a Lista de Ofertas do catálogo
  const [abaParceira, setAbaParceira] = useState<'aquecimento' | 'ofertas'>('aquecimento');
  const [totalOfertasParceira, setTotalOfertasParceira] = useState<number | null>(null);

  // Quem já foi chamado na Lista Prime sai dela na hora (guardado no aparelho por 7 dias,
  // além do último contato salvo no banco), pra ninguém receber a mensagem duas vezes.
  const [chamadosPrime, setChamadosPrime] = useState<Record<string, number>>({});
  useEffect(() => {
    try {
      const salvo = JSON.parse(localStorage.getItem('lista-prime-chamados') || '{}') as Record<string, number>;
      const limite = Date.now() - 7 * 864e5;
      setChamadosPrime(Object.fromEntries(Object.entries(salvo).filter(([, t]) => t > limite)));
    } catch { /* sem armazenamento */ }
  }, []);
  function marcarChamadoPrime(id: string) {
    setChamadosPrime(prev => {
      const novo = { ...prev, [id]: Date.now() };
      try { localStorage.setItem('lista-prime-chamados', JSON.stringify(novo)); } catch { /* sem armazenamento */ }
      return novo;
    });
  }

  // Lista Prime: o dinheiro de verdade — crédito liberado, carnê terminando e VIPs.
  // Liberada pra Parceira de Vendas depois que ela zera a lista de aquecimento.
  const listaPrime = useMemo(() => {
    const out: { cliente: EnrichedCliente; motivo: string; script: ScriptDef }[] = [];
    enriched.forEach(c => {
      if (c.status === 'ATRASADO' || !c.telefone) return;
      // já chamado nos últimos 7 dias: sai da lista
      if (chamadosPrime[c.id] || (c.ultimo_contato && daysSince(c.ultimo_contato) < 7)) return;
      if (c.diasParaTermino !== null && c.diasParaTermino <= 0) {
        out.push({ cliente: c, motivo: 'Crédito liberado 🎄', script: SCRIPTS.carneEncerrado });
      } else if (c.diasParaTermino !== null && c.diasParaTermino <= 30) {
        out.push({ cliente: c, motivo: 'Carnê terminando', script: SCRIPTS.carne });
      } else if (c.isVip) {
        out.push({ cliente: c, motivo: 'Cliente VIP ⭐', script: SCRIPTS.posvenda });
      }
    });
    return out.slice(0, 40);
  }, [enriched, chamadosPrime]);

  const acaoDoDia: AcaoDoDia[] = useMemo(() => {
    const list: AcaoDoDia[] = [];
    // script que combina com o cliente para os motivos "genéricos" (atraso, follow-up)
    const scriptPadrao = (c: EnrichedCliente): ScriptDef =>
      c.origem === 'Indicado pela loja' ? INDICADO_LOJA_SCRIPTS.parabenizacao
      : c.status === 'PROSPECT' ? PROSPECT_SCRIPTS.abordagem
      : SCRIPTS.posvenda;
    enriched.forEach(c => {
      const candidatos: AcaoDoDia[] = [];
      if (c.status === 'ATRASADO') {
        const scriptAtraso = c.origem === 'Indicado pela loja' ? scriptPadrao(c) : SCRIPTS.atraso;
        candidatos.push({ cliente: c, motivo: 'Em atraso — ligar hoje', icon: AlertTriangle, cor: 'var(--rust)', prioridade: 100, script: scriptAtraso });
      }
      if (c.proximo_contato && daysUntil(parseDataLocal(c.proximo_contato)) <= 0) {
        const motivoContato = c.status === 'PROSPECT' ? 'Follow-up de venda pendente' : 'Contato de pós-venda vencido';
        candidatos.push({ cliente: c, motivo: motivoContato, icon: Clock, cor: 'var(--slate)', prioridade: 90, script: scriptPadrao(c) });
      }
      if (c.status !== 'QUITADO' && c.diasParaTermino !== null) {
        if (c.diasParaTermino < 0) {
          candidatos.push({ cliente: c, motivo: `Carnê encerrado há ${Math.abs(c.diasParaTermino)}d — crédito liberado, oferecer recompra`, icon: Repeat, cor: 'var(--gold)', prioridade: 80, script: SCRIPTS.carneEncerrado });
        } else if (c.diasParaTermino <= 15) {
          candidatos.push({ cliente: c, motivo: `Carnê termina em ${c.diasParaTermino}d — oferecer recompra`, icon: Repeat, cor: 'var(--gold)', prioridade: 85, script: SCRIPTS.carne });
        } else if (c.diasParaTermino <= 30) {
          candidatos.push({ cliente: c, motivo: `Carnê termina em ${c.diasParaTermino}d — preparar oferta`, icon: Repeat, cor: 'var(--gold)', prioridade: 70, script: SCRIPTS.carne });
        }
      }
      // Carteira 2.0: notificações de aniversário e de "1 ano de compra" (evento passado)
      // foram removidas da Ação do Dia — mantemos só os gatilhos de venda/recompra.
      if (c.temperatura === 'frio' && c.status === 'ATIVO') {
        candidatos.push({ cliente: c, motivo: `Esfriando — sem contato há ${c.diasDesdeContato}d`, icon: Snowflake, cor: 'var(--slate)', prioridade: 50, script: SCRIPTS.reativacao });
      }
      if (candidatos.length) {
        candidatos.sort((a, b) => b.prioridade - a.prioridade);
        list.push(candidatos[0]);
      }
    });
    return list.sort((a, b) => b.prioridade - a.prioridade);
  }, [enriched]);

  const cadastrosIncompletos = useMemo(() => {
    return enriched
      .map(c => {
        const faltando: string[] = [];
        if (!c.telefone) faltando.push('telefone');
        if (c.status !== 'PROSPECT' && !c.produto) faltando.push('produto');
        return { cliente: c, faltando };
      })
      .filter(x => x.faltando.length > 0);
  }, [enriched]);

  const stats = useMemo(() => {
    const total = enriched.length;
    const atrasados = enriched.filter(c => c.status === 'ATRASADO').length;
    const vips = enriched.filter(c => c.isVip).length;
    return { total, atrasados, vips, acaoHoje: acaoDoDia.length, incompletos: cadastrosIncompletos.length };
  }, [enriched, acaoDoDia, cadastrosIncompletos]);

  const statTotalAnim = useCountUp(stats.total);
  const statAcaoHojeAnim = useCountUp(stats.acaoHoje);
  const statAtrasadosAnim = useCountUp(stats.atrasados);
  const statVipsAnim = useCountUp(stats.vips);
  const statIncompletosAnim = useCountUp(stats.incompletos);

  const vendasMes = useMemo(() => {
    const now = new Date();
    return enriched.reduce((sum, c) => {
      if (!c.data_compra || !c.valor_total) return sum;
      const d = parseDataLocal(c.data_compra);
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return sum + c.valor_total;
      return sum;
    }, 0);
  }, [enriched]);

  /** Últimos 6 meses: usa o ajuste manual se existir pro mês, senão soma direto dos
   * clientes cadastrados (o jeito normal) — assim um mês com lançamento incompleto
   * (ex: julho) pode ser corrigido sem mexer em cadastro de cliente nenhum. */
  const historicoMensal = useMemo(() => {
    const overridePorMes = new Map(vendasHistoricoMensal.map(v => [v.mes, v]));
    const somaPorMesClientes = new Map<string, number>();
    clients.forEach(c => {
      if (!c.data_compra || !c.valor_total) return;
      const key = monthKey(c.data_compra);
      somaPorMesClientes.set(key, (somaPorMesClientes.get(key) ?? 0) + c.valor_total);
    });
    const hoje = new Date();
    const meses: { mes: string; valor: number; manual: boolean }[] = [];
    for (let i = 0; i < 6; i++) {
      const ref = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
      const key = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}`;
      const override = overridePorMes.get(key);
      meses.push({
        mes: key,
        valor: override ? override.valor_total : (somaPorMesClientes.get(key) ?? 0),
        manual: !!override,
      });
    }
    return meses;
  }, [clients, vendasHistoricoMensal]);

  const comissaoMes = useMemo(() => {
    const now = new Date();
    return enriched.reduce((sum, c) => {
      if (!c.data_compra || !c.valor_total) return sum;
      const d = parseDataLocal(c.data_compra);
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
        return sum + comissaoVenda(c.produto, c.valor_total);
      }
      return sum;
    }, 0);
  }, [enriched]);

  const vendasPorCategoria = useMemo(() => {
    const now = new Date();
    const totais: Record<CategoriaProduto, number> = { MOVEIS: 0, TV: 0, OUTROS: 0 };
    enriched.forEach(c => {
      if (!c.data_compra || !c.valor_total) return;
      const d = parseDataLocal(c.data_compra);
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
        const porCategoria = valorPorCategoria(c.produto, c.valor_total);
        CATEGORIA_ORDEM.forEach(cat => { totais[cat] += porCategoria[cat]; });
      }
    });
    return totais;
  }, [enriched]);

  const primeiraDataCompra = useMemo(() => {
    const datas = clients.map(c => c.data_compra).filter((d): d is string => !!d).sort();
    return datas[0] ?? null;
  }, [clients]);

  const ritmoRecenteDiario = useMemo(() => {
    const now = new Date();
    const janela = 7;
    const diaFim = now.getDate();
    let diaInicio = Math.max(1, diaFim - janela + 1);
    // não deixa a janela recuar antes da primeira venda registrada no mês — senão os dias
    // "zerados" de antes de você começar a vender puxam o ritmo médio pra baixo à toa
    if (primeiraDataCompra) {
      const [py, pm, pd] = primeiraDataCompra.split('-').map(Number);
      if (py === now.getFullYear() && pm === now.getMonth() + 1 && pd > diaInicio) diaInicio = pd;
    }
    const dias = diaFim - diaInicio + 1;
    const soma = enriched.reduce((sum, c) => {
      if (!c.data_compra || !c.valor_total) return sum;
      const d = parseDataLocal(c.data_compra);
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() >= diaInicio && d.getDate() <= diaFim) {
        return sum + c.valor_total;
      }
      return sum;
    }, 0);
    return soma / dias;
  }, [enriched, primeiraDataCompra]);

  const vendasUltimos14 = useMemo(() => {
    const dias: { iso: string; valor: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const iso = localIso(d);
      const valor = enriched.reduce((sum, c) => c.data_compra === iso ? sum + (c.valor_total || 0) : sum, 0);
      dias.push({ iso, valor });
    }
    return dias;
  }, [enriched]);

  const vendasPeriodoAnterior14 = useMemo(() => {
    let soma = 0;
    for (let i = 27; i >= 14; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const iso = localIso(d);
      soma += enriched.reduce((sum, c) => c.data_compra === iso ? sum + (c.valor_total || 0) : sum, 0);
    }
    return soma;
  }, [enriched]);

  const totalUltimos14 = useMemo(() => vendasUltimos14.reduce((sum, d) => sum + d.valor, 0), [vendasUltimos14]);
  const variacaoPeriodo = vendasPeriodoAnterior14 > 0 ? ((totalUltimos14 - vendasPeriodoAnterior14) / vendasPeriodoAnterior14) * 100 : null;
  const melhorDiaPeriodo = useMemo(() => {
    const maiorValor = Math.max(0, ...vendasUltimos14.map(d => d.valor));
    return maiorValor > 0 ? vendasUltimos14.find(d => d.valor === maiorValor) ?? null : null;
  }, [vendasUltimos14]);

  const vendasDoDiaSelecionado = useMemo(() => {
    if (!diaSelecionado) return [];
    return enriched.filter(c => c.data_compra === diaSelecionado);
  }, [enriched, diaSelecionado]);

  function handleDayClick(iso: string) {
    setDiaSelecionado(prev => (prev === iso ? null : iso));
  }

  // sugestões de produto = curadoria fixa + tudo que já foi digitado alguma vez nos seus
  // clientes — assim qualquer produto "novo" que você cadastrar num cliente já vira sugestão
  // pra sempre nos próximos cadastros, sem precisar de nenhuma ação extra
  const produtosConhecidos = useMemo(() => {
    const vistos = new Map<string, string>();
    PRODUTOS_SUGERIDOS.forEach(p => vistos.set(normalizeText(p), p));
    clients.forEach(c => {
      splitProdutos(c.produto).forEach(item => {
        const chave = normalizeText(item);
        if (chave && !vistos.has(chave)) vistos.set(chave, item);
      });
    });
    return [...vistos.values()];
  }, [clients]);

  const produtosMaisVendidos = useMemo(() => {
    // conta ocorrências, não valor — uma venda com vários produtos não tem o preço de
    // cada item em separado, então "quanto vendeu de cada" seria uma estimativa falsa
    const mapa = new Map<string, { nome: string; count: number }>();
    clients.forEach(c => {
      if (c.status === 'PROSPECT') return;
      splitProdutos(c.produto).forEach(item => {
        const chave = normalizeText(item);
        if (!chave) return;
        const atual = mapa.get(chave) || { nome: item, count: 0 };
        atual.count += 1;
        mapa.set(chave, atual);
      });
    });
    return [...mapa.values()].sort((a, b) => b.count - a.count || a.nome.localeCompare(b.nome)).slice(0, 8);
  }, [clients]);

  const conversao = useMemo(() => {
    const convertidos = clients.filter(c => c.data_conversao).length;
    const aindaProspect = clients.filter(c => c.status === 'PROSPECT').length;
    const totalHistorico = convertidos + aindaProspect;
    const taxa = totalHistorico > 0 ? (convertidos / totalHistorico) * 100 : null;

    const toDateOnly = (iso: string) => {
      const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
      return new Date(y, m - 1, d);
    };
    const duracoes = clients
      .filter(c => c.data_conversao && c.criado_em)
      .map(c => daysBetween(toDateOnly(c.criado_em as string), toDateOnly(c.data_conversao as string)))
      .filter(d => d >= 0);
    const cicloMedio = duracoes.length > 0 ? duracoes.reduce((a, b) => a + b, 0) / duracoes.length : null;

    return { convertidos, aindaProspect, totalHistorico, taxa, cicloMedio };
  }, [clients]);

  // prospect que na real já virou cliente por fora (cadastro novo manual em vez de usar
  // "Converter em venda") — detecta pelo mesmo telefone aparecendo num prospect e num não-prospect
  const duplicadosDetectados = useMemo(() => {
    const clientesPorTelefone = new Map<string, Cliente>();
    clients.forEach(c => {
      if (c.status === 'PROSPECT') return;
      const tel = onlyDigits(c.telefone);
      if (tel.length >= 8) clientesPorTelefone.set(tel, c);
    });
    const pares: { prospect: Cliente; cliente: Cliente }[] = [];
    clients.forEach(c => {
      if (c.status !== 'PROSPECT') return;
      const tel = onlyDigits(c.telefone);
      if (tel.length < 8) return;
      const match = clientesPorTelefone.get(tel);
      if (match) pares.push({ prospect: c, cliente: match });
    });
    return pares;
  }, [clients]);
  const duplicadosVisiveis = useMemo(
    () => duplicadosDetectados.filter(p => !duplicadosIgnorados.has(p.prospect.id)),
    [duplicadosDetectados, duplicadosIgnorados]
  );

  const mesesDisponiveis = useMemo(() => {
    const set = new Set<string>();
    set.add(monthKey(todayIso()));
    clients.forEach(c => { if (c.data_compra) set.add(monthKey(c.data_compra)); });
    return [...set].sort().reverse();
  }, [clients]);

  const relatorioData = useMemo(() => {
    const doMes = enriched.filter(c => c.data_compra && monthKey(c.data_compra) === relatorioMes);
    const vendas = doMes.reduce((sum, c) => sum + (c.valor_total || 0), 0);
    const comissao = doMes.reduce((sum, c) => sum + comissaoVenda(c.produto, c.valor_total), 0);
    const categorias: Record<CategoriaProduto, number> = { MOVEIS: 0, TV: 0, OUTROS: 0 };
    doMes.forEach(c => {
      const porCategoria = valorPorCategoria(c.produto, c.valor_total);
      CATEGORIA_ORDEM.forEach(cat => { categorias[cat] += porCategoria[cat]; });
    });
    const indicacoes = doMes.filter(c => c.indicado_por).length;
    const clientesDoMes = [...doMes].sort((a, b) => (a.data_compra || '').localeCompare(b.data_compra || ''));
    return { clientesNovos: doMes.length, vendas, comissao, categorias, indicacoes, clientesDoMes };
  }, [enriched, relatorioMes]);

  // separa produto e marca de cada item vendido no mês (ex: "Geladeira Electrolux" vira
  // produto "Geladeira" + marca "Electrolux"), pra dar pra filtrar as duas coisas juntas
  const relatorioProdutosMarcas = useMemo(() => {
    const porProduto = new Map<string, { nome: string; count: number }>();
    const porMarca = new Map<string, { nome: string; count: number }>();
    relatorioData.clientesDoMes.forEach(c => {
      splitProdutos(c.produto).forEach(item => {
        const { produtoBase, marca } = analisarItemProduto(item);
        const chaveP = normalizeText(produtoBase);
        if (chaveP) {
          const atual = porProduto.get(chaveP) || { nome: produtoBase, count: 0 };
          atual.count += 1;
          porProduto.set(chaveP, atual);
        }
        if (marca) {
          const chaveM = normalizeText(marca);
          const atual = porMarca.get(chaveM) || { nome: marca, count: 0 };
          atual.count += 1;
          porMarca.set(chaveM, atual);
        }
      });
    });
    return {
      produtos: [...porProduto.values()].sort((a, b) => b.count - a.count || a.nome.localeCompare(b.nome)),
      marcas: [...porMarca.values()].sort((a, b) => b.count - a.count || a.nome.localeCompare(b.nome)),
    };
  }, [relatorioData.clientesDoMes]);

  const relatorioClientesFiltrados = useMemo(() => {
    if (!relatorioProdutoFiltro && !relatorioMarcaFiltro) return relatorioData.clientesDoMes;
    return relatorioData.clientesDoMes.filter(c =>
      splitProdutos(c.produto).some(item => {
        const { produtoBase, marca } = analisarItemProduto(item);
        const bateProduto = !relatorioProdutoFiltro || produtoBase === relatorioProdutoFiltro;
        const bateMarca = !relatorioMarcaFiltro || marca === relatorioMarcaFiltro;
        return bateProduto && bateMarca;
      })
    );
  }, [relatorioData.clientesDoMes, relatorioProdutoFiltro, relatorioMarcaFiltro]);

  useEffect(() => {
    setRelatorioProdutoFiltro('');
    setRelatorioMarcaFiltro('');
  }, [relatorioMes]);

  const metaCalc = useMemo(() => {
    const now = new Date();
    const diasNoMes = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const diasRestantes = diasUteisRestantes(now, diasNoMes);
    const valorRestante = metaMensal ? Math.max(0, metaMensal - vendasMes) : null;
    const metaDiaria = valorRestante !== null ? valorRestante / diasRestantes : null;
    const pct = metaMensal && metaMensal > 0 ? Math.min(100, (vendasMes / metaMensal) * 100) : 0;
    // projeta com base no ritmo dos últimos dias (não na média do mês inteiro), senão um
    // começo de mês devagar arrasta a projeção pra baixo mesmo que o ritmo atual seja forte
    const diasFuturos = Math.max(0, diasRestantes - 1);
    const projecaoFimMes = vendasMes + ritmoRecenteDiario * diasFuturos;
    const projecaoPct = metaMensal && metaMensal > 0 ? (projecaoFimMes / metaMensal) * 100 : 0;
    return { diasRestantes, valorRestante, metaDiaria, pct, projecaoFimMes, projecaoPct };
  }, [metaMensal, vendasMes, ritmoRecenteDiario]);

  const metaPctAnim = useCountUp(metaCalc.pct);
  const vendasMesAnim = useCountUp(vendasMes);
  const comissaoMesAnim = useCountUp(comissaoMes);
  const diasRestantesAnim = useCountUp(metaCalc.diasRestantes);
  const valorRestanteAnim = useCountUp(metaCalc.valorRestante ?? 0);
  const metaDiariaAnim = useCountUp(metaCalc.metaDiaria ?? 0);
  const projecaoFimMesAnim = useCountUp(metaCalc.projecaoFimMes);
  const projecaoPctAnim = useCountUp(metaCalc.projecaoPct);

  const [showConfetti, setShowConfetti] = useState(false);
  const [metasHistorico, setMetasHistorico] = useState<MetaHistorico[]>([]);
  const prevMetaPctRef = useRef(0);

  const loadMetasHistorico = useCallback(async () => {
    const { data } = await supabase.from('metas_historico').select('*').order('mes', { ascending: false }).limit(12);
    if (data) setMetasHistorico(data as MetaHistorico[]);
  }, [supabase]);
  useEffect(() => { loadMetasHistorico(); }, [loadMetasHistorico]);

  const metaBatidaEsteMes = useMemo(
    () => metasHistorico.find(m => m.mes === monthKey(todayIso())) ?? null,
    [metasHistorico]
  );
  const metaHistoricoAnterior = useMemo(
    () => metasHistorico.filter(m => m.mes !== monthKey(todayIso())).slice(0, 5),
    [metasHistorico]
  );

  async function registrarMetaBatida() {
    if (!metaMensal) return;
    const hoje = new Date();
    // só grava na primeira vez — sem isso, toda vez que a página recarrega (e a ref de
    // "já passou de 100%" reseta), ele regravaria o dia de hoje por cima do valor original
    await supabase.from('metas_historico').upsert(
      {
        mes: monthKey(todayIso()),
        meta_mensal: metaMensal,
        dia_meta_batida: hoje.getDate(),
        data_meta_batida: todayIso(),
      },
      { onConflict: 'user_id,mes', ignoreDuplicates: true }
    );
    loadMetasHistorico();
  }

  useEffect(() => {
    if (metaCalc.pct >= 100 && prevMetaPctRef.current < 100) {
      setShowConfetti(true);
      const t = setTimeout(() => setShowConfetti(false), 3200);
      registrarMetaBatida();
      prevMetaPctRef.current = metaCalc.pct;
      return () => clearTimeout(t);
    }
    prevMetaPctRef.current = metaCalc.pct;
  }, [metaCalc.pct]);

  const avgTicket = useMemo(() => {
    const valores = clients.map(c => c.valor_total).filter((v): v is number => typeof v === 'number' && v > 0);
    if (valores.length === 0) return null;
    return valores.reduce((a, b) => a + b, 0) / valores.length;
  }, [clients]);

  const oportunidadesMeta = useMemo(() => {
    type Oportunidade = { cliente: EnrichedCliente; motivo: string; urgencia: number };
    const list: Oportunidade[] = [];
    enriched.forEach(c => {
      if (c.status !== 'QUITADO' && c.diasParaTermino !== null && c.diasParaTermino <= 45) {
        list.push({ cliente: c, motivo: `Carnê libera crédito em ${Math.max(c.diasParaTermino, 0)}d`, urgencia: 100 - c.diasParaTermino });
        return;
      }
      if (c.data_compra) {
        const dias = daysSince(c.data_compra);
        if (dias >= 330 && dias <= 400) {
          list.push({ cliente: c, motivo: 'Aniversário de compra — hora do upgrade', urgencia: 60 });
          return;
        }
      }
      if (c.temperatura === 'quente' && c.isVip) {
        list.push({ cliente: c, motivo: 'Cliente VIP aquecido — bom momento pra oferecer', urgencia: 40 });
      }
    });
    return list.sort((a, b) => b.urgencia - a.urgencia).slice(0, 8);
  }, [enriched]);

  const somaOportunidades = useMemo(() => {
    if (!avgTicket) return 0;
    return oportunidadesMeta.reduce((sum, o) => oportunidadesExcluidas.has(o.cliente.id) ? sum : sum + avgTicket, 0);
  }, [oportunidadesMeta, oportunidadesExcluidas, avgTicket]);

  function toggleOportunidade(id: string) {
    setOportunidadesExcluidas(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const filtered = useMemo(() => {
    let list = enriched;
    if (statusFilter === 'QUITADO') {
      list = list.filter(c => c.status === 'QUITADO' || c.forma_pagamento === 'A_VISTA');
    } else if (statusFilter !== 'TODOS') {
      list = list.filter(c => c.status === statusFilter);
    }
    if (origemLojaFiltro) {
      list = list.filter(c => c.origem === 'Indicado pela loja');
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(c =>
        c.nome.toLowerCase().includes(q) ||
        (c.produto || '').toLowerCase().includes(q) ||
        (onlyDigits(q).length > 0 && onlyDigits(c.telefone).includes(onlyDigits(q)))
      );
    }
    return [...list].sort((a, b) => {
      if (sortBy === 'termino') {
        if (a.diasParaTermino === null) return 1;
        if (b.diasParaTermino === null) return -1;
        return a.diasParaTermino - b.diasParaTermino;
      }
      if (sortBy === 'nome') return a.nome.localeCompare(b.nome);
      if (sortBy === 'recente') return new Date(b.data_compra || 0).getTime() - new Date(a.data_compra || 0).getTime();
      return 0;
    });
  }, [enriched, statusFilter, origemLojaFiltro, search, sortBy]);

  const kanbanColunas = useMemo(() => {
    const porStatus: Record<StatusKey, EnrichedCliente[]> = { PROSPECT: [], ATIVO: [], ATRASADO: [], NEGOCIANDO: [], QUITADO: [] };
    let base = enriched;
    if (search.trim()) {
      const q = search.toLowerCase();
      base = base.filter(c =>
        c.nome.toLowerCase().includes(q) ||
        (c.produto || '').toLowerCase().includes(q) ||
        (onlyDigits(q).length > 0 && onlyDigits(c.telefone).includes(onlyDigits(q)))
      );
    }
    base.forEach(c => { porStatus[c.status]?.push(c); });
    return porStatus;
  }, [enriched, search]);

  function field<K extends keyof Cliente>(name: K) {
    return {
      value: (form[name] ?? '') as string | number,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
        setForm({ ...form, [name]: e.target.value }),
    };
  }

  // lista de origens já usadas — vira um seletor no formulário em vez de texto livre,
  // porque o filtro "Indicados pela loja" compara o texto exato: um valor digitado
  // diferente (acento, maiúscula) fazia o cliente sumir do filtro sem nenhum aviso
  const origensExistentes = useMemo(
    () => Array.from(new Set(clients.map(c => c.origem).filter((o): o is string => !!o))).sort((a, b) => a.localeCompare(b)),
    [clients]
  );
  const origemNaoListada = !!form.origem && !origensExistentes.includes(form.origem);
  const mostrarOrigemComoTexto = origemNovaMode || origemNaoListada;

  const previewTermino = form.data_compra && form.numero_parcelas
    ? addMonths(form.data_compra, Number(form.numero_parcelas)).toLocaleDateString('pt-BR')
    : null;
  const isProspectForm = form.status === 'PROSPECT';

  const produtoItems = splitProdutos(form.produto);
  const produtoSugestoesFiltradas = produtosConhecidos.filter(p =>
    !produtoItems.some(item => item.toLowerCase() === p.toLowerCase()) &&
    (produtoDraft.trim() === '' || normalizeText(p).includes(normalizeText(produtoDraft)))
  ).slice(0, 8);

  function addProdutoItem(raw?: string) {
    const value = (raw ?? produtoDraft).trim();
    setProdutoDraft('');
    if (!value) return;
    if (produtoItems.some(p => p.toLowerCase() === value.toLowerCase())) return;
    setForm({ ...form, produto: [...produtoItems, value].join(', ') });
  }
  function removeProdutoItem(item: string) {
    setForm({ ...form, produto: produtoItems.filter(p => p !== item).join(', ') });
  }

  function addObservacaoSugerida(texto: string) {
    const atual = (form.observacoes || '').trim();
    if (atual.includes(texto)) return;
    const novo = atual ? `${atual}\n${texto}` : texto;
    setForm({ ...form, observacoes: novo });
  }

  return (
    <div className="carteira-app">
      {isOffline && (
        <div className="offline-banner">
          <PhoneOff size={13} /> Sem conexão com a internet — as informações podem estar desatualizadas.
        </div>
      )}
      {showConfetti && <Confetti />}
      {loading ? (
        <div className="loading-msg">carregando carteira...</div>
      ) : (
        <>
          <div className="top-header">
            <div>
              <img src="/logo-lojas-cem.png" alt="Lojas CEM" className="header-logo" />
              <div className="eyebrow">Lojas CEM · Pós-venda</div>
              <h1 className="title">Minha Carteira</h1>
              <div className="subtitle">{userNome || userEmail} · {stats.total} cliente{stats.total !== 1 ? 's' : ''}</div>
            </div>
            <div className="header-actions">
              <button className="backup-btn jarbas-btn" onClick={() => setJarbasOpen(true)}><Bot size={13} /> Jarbas</button>
              <button className="backup-btn" onClick={() => setTourOpen(true)}><HelpCircle size={13} /> Como usar</button>
              <button className="backup-btn" onClick={toggleTheme} title={theme === 'dark' ? 'Modo claro' : 'Modo escuro'}>
                {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
              </button>
              {pushSupported && (
                <button className="backup-btn" onClick={handleAtivarNotificacoes} disabled={pushSubscribed}>
                  <Bell size={13} /> {pushSubscribed ? 'Avisos ativos' : 'Ativar avisos'}
                </button>
              )}
              <button className="backup-btn" onClick={() => setRelatorioOpen(true)}><ClipboardList size={13} /> Relatório</button>
              <button className="backup-btn" onClick={exportCsv}><Download size={13} /> Exportar planilha</button>
              <div className="avisos-wrap" onClick={e => e.stopPropagation()}>
                <button className="backup-btn" onClick={() => setAvisosOpen(o => !o)} title="Últimos avisos do sistema">
                  <Clock size={13} /> Avisos
                </button>
                {avisosOpen && (
                  <div className="avisos-pop">
                    <div className="avisos-pop-title">Últimos avisos</div>
                    {toastHistory.length === 0 ? (
                      <div className="avisos-pop-vazio">Nada ainda nessa sessão.</div>
                    ) : (
                      toastHistory.map((t, i) => (
                        <div key={i} className="avisos-pop-item">
                          <span className="avisos-pop-hora mono">{t.hora}</span>
                          <span>{t.msg}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
              <button className="logout-btn" onClick={handleLogout}><LogOut size={13} /> Sair</button>
            </div>
          </div>

          {errorMsg && <div className="error-banner">{errorMsg}</div>}

          {view !== 'home' && (
            <div className="subnav">
              <button type="button" className="subnav-back" onClick={goHome}><ChevronLeft size={18} /> Início</button>
              <span className="subnav-title">{VIEW_TITLES[view]}</span>
            </div>
          )}

          {view === 'home' && (<>
          <div className={`meta-hero ${metaCalc.pct >= 100 ? 'meta-hero-done' : ''}`}>
            <div className="meta-hero-top">
              <div className="meta-label"><Target size={15} /> Meta do mês</div>
              <div className="meta-hero-top-actions">
                {editingMeta ? (
                  <input
                    autoFocus
                    className="meta-input"
                    value={metaInput}
                    onChange={e => setMetaInput(e.target.value)}
                    onBlur={handleSaveMeta}
                    onKeyDown={e => e.key === 'Enter' && handleSaveMeta()}
                    placeholder="0,00"
                  />
                ) : (
                  <button className="meta-set-btn" onClick={() => { setMetaInput(String(metaMensal ?? '')); setEditingMeta(true); }}>
                    {metaMensal ? 'Editar' : 'Definir meta'}
                  </button>
                )}
                <button type="button" className="meta-collapse-btn" onClick={() => setMetaOpen(o => !o)} title={metaOpen ? 'Recolher' : 'Expandir'}>
                  <ChevronDown size={16} style={{ transform: metaOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }} />
                </button>
              </div>
            </div>

            {!metaOpen && metaMensal && (
              <div className="meta-mini-summary">
                <div className="meta-mini-summary-pct mono">{metaCalc.pct >= 100 ? '🏆' : `${Math.round(metaCalc.pct)}%`}</div>
                <div className="meta-track-mini"><div className="meta-fill-mini" style={{ width: `${metaCalc.pct}%` }} /></div>
                <div className="meta-mini-summary-txt mono">{formatBRL(vendasMes)} de {formatBRL(metaMensal)}</div>
              </div>
            )}

            {metaOpen && (metaMensal ? (
              <>
                <div className="meta-pct-big mono">
                  {metaCalc.pct >= 100 ? '🏆 Meta batida!' : `${Math.round(metaPctAnim)}%`}
                </div>
                <div className="meta-track-big">
                  <div className="meta-fill-big" style={{ width: `${metaCalc.pct}%` }} />
                  <div className="meta-tick" style={{ left: '25%' }} />
                  <div className="meta-tick" style={{ left: '50%' }} />
                  <div className="meta-tick" style={{ left: '75%' }} />
                  <Trophy size={16} className="meta-trophy" />
                </div>
                <div className="meta-numbers mono">{formatBRL(vendasMesAnim)} de {formatBRL(metaMensal)}</div>

                <button type="button" className="meta-detalhes-toggle" onClick={() => setMetaDetalhesOpen(o => !o)}>
                  {metaDetalhesOpen ? 'Ocultar detalhes da meta' : 'Ver detalhes da meta'}
                  <ChevronDown size={14} style={{ transform: metaDetalhesOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }} />
                </button>

                {metaDetalhesOpen && <>
                {metaBatidaEsteMes && (
                  <div className="meta-dias-batida">
                    🏆 Bateu em {metaBatidaEsteMes.dia_meta_batida} dia{metaBatidaEsteMes.dia_meta_batida > 1 ? 's' : ''} esse mês
                  </div>
                )}

                {metaHistoricoAnterior.length > 0 && (
                  <div className="meta-historico">
                    <div className="meta-historico-title">Histórico — dias até bater a meta</div>
                    <div className="meta-historico-lista">
                      {metaHistoricoAnterior.map(m => (
                        <div key={m.mes} className="meta-historico-item">
                          <span>{monthLabel(m.mes)}</span>
                          <span className="mono">{m.dia_meta_batida} dia{m.dia_meta_batida > 1 ? 's' : ''}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {historicoMensal.filter(h => h.mes !== monthKey(todayIso()) && h.valor > 0).length > 0 && (
                  <div className="meta-historico">
                    <div className="meta-historico-title">Histórico Mensal — total de vendas</div>
                    <div className="meta-historico-lista">
                      {historicoMensal.filter(h => h.mes !== monthKey(todayIso()) && h.valor > 0).map(h => (
                        <div key={h.mes} className="meta-historico-item">
                          <span>{monthLabel(h.mes)}</span>
                          <span className="mono">{formatBRL(h.valor)}{h.manual ? ' · ajustado' : ''}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="projecao-box">
                  <div className="projecao-label">
                    <Rocket size={13} /> Projeção pro fim do mês, no seu ritmo atual
                    <HelpTip variant="on-dark" label="Projeção" text="Pega o quanto você já vendeu esse mês, divide pelos dias já passados e multiplica pelo total de dias do mês — ou seja, é uma estimativa de onde você vai terminar se mantiver o ritmo de vendas de agora." />
                  </div>
                  <div className="projecao-track">
                    <div
                      className={`projecao-fill${metaCalc.projecaoPct >= 100 ? ' projecao-fill-over' : ''}`}
                      style={{ width: `${Math.min(100, metaCalc.projecaoPct)}%` }}
                    />
                  </div>
                  <div className="projecao-numbers mono">
                    {formatBRL(projecaoFimMesAnim)} · {Math.round(projecaoPctAnim)}% da meta
                    {metaCalc.projecaoPct >= 100 ? (
                      <span className="projecao-over-tag"> · supera em {formatBRL(metaCalc.projecaoFimMes - metaMensal)}</span>
                    ) : (
                      <span className="projecao-under-tag"> · fica {formatBRL(metaMensal - metaCalc.projecaoFimMes)} abaixo</span>
                    )}
                  </div>
                </div>

                <div className="meta-mini-stats">
                  <div className="meta-mini">
                    <CalendarDays size={14} className="meta-mini-icon" />
                    <div className="meta-mini-text"><div className="meta-mini-num mono">{Math.round(diasRestantesAnim)}</div><div className="meta-mini-label">dias úteis restantes <HelpTip variant="on-dark" label="Dias úteis restantes" text="Conta só os dias que faltam até o fim do mês descontando sábados e domingos — os dias em que você efetivamente trabalha na loja." /></div></div>
                  </div>
                  <div className="meta-mini">
                    <Wallet size={14} className="meta-mini-icon" />
                    <div className="meta-mini-text"><div className="meta-mini-num mono">{formatBRL(valorRestanteAnim)}</div><div className="meta-mini-label">falta pra meta</div></div>
                  </div>
                  <div className="meta-mini">
                    <TrendingUp size={14} className="meta-mini-icon" />
                    <div className="meta-mini-text"><div className="meta-mini-num mono">{metaCalc.valorRestante === 0 ? 'R$ 0' : formatBRL(metaDiariaAnim)}</div><div className="meta-mini-label">vender por dia</div></div>
                  </div>
                  <div className="meta-mini">
                    <Coins size={14} className="meta-mini-icon" />
                    <div className="meta-mini-text"><div className="meta-mini-num mono">{formatBRL(comissaoMesAnim)}</div><div className="meta-mini-label">comissão estimada <HelpTip variant="on-dark" label="Comissão estimada" text="Estimativa aproximada: móveis rendem 2,5% de comissão, TV 0,5%, e os demais produtos usam uma taxa média — pode variar um pouco do valor real conforme a categoria exata de cada venda." /></div></div>
                  </div>
                </div>

                <div className="piso-box">
                  <div className="piso-label">
                    Comissão vs. piso garantido ({formatBRL(SALARIO_MINIMO_GARANTIDO)})
                    <HelpTip variant="on-dark" label="Piso garantido" text="É o valor mínimo que a loja garante de comissão no mês, mesmo que suas vendas gerem menos que isso — essa barra mostra o quanto da sua comissão estimada já cobre esse piso." />
                  </div>
                  <div className="piso-track">
                    <div className="piso-fill" style={{ width: `${Math.min(100, (comissaoMes / SALARIO_MINIMO_GARANTIDO) * 100)}%` }} />
                  </div>
                  <div className="piso-numbers mono">
                    {formatBRL(comissaoMesAnim)} de {formatBRL(SALARIO_MINIMO_GARANTIDO)} · {Math.min(100, (comissaoMes / SALARIO_MINIMO_GARANTIDO) * 100).toFixed(0)}%
                  </div>
                </div>

                <div className="categorias-box">
                  <div className="categorias-title">Metas por categoria</div>
                  {CATEGORIA_ORDEM.map(cat => {
                    const meta = metasCategoria[cat];
                    const vendido = vendasPorCategoria[cat];
                    const pct = meta ? Math.min(100, (vendido / meta) * 100) : 0;
                    return (
                      <div key={cat} className="categoria-row">
                        <div className="categoria-row-top">
                          <span className="categoria-nome">{CATEGORIA_LABELS[cat]}</span>
                          {editingCategoria === cat ? (
                            <input
                              autoFocus
                              className="meta-input categoria-input"
                              value={categoriaInput}
                              onChange={e => setCategoriaInput(e.target.value)}
                              onBlur={() => handleSaveMetaCategoria(cat)}
                              onKeyDown={e => e.key === 'Enter' && handleSaveMetaCategoria(cat)}
                              placeholder="0,00"
                            />
                          ) : (
                            <button
                              className="meta-set-btn"
                              onClick={() => { setCategoriaInput(String(meta ?? '')); setEditingCategoria(cat); }}
                            >
                              {meta ? 'Editar' : 'Definir'}
                            </button>
                          )}
                        </div>
                        {meta ? (
                          <>
                            <div className="categoria-track">
                              <div className="categoria-fill" style={{ width: `${pct}%` }} />
                            </div>
                            <div className="categoria-numbers mono">{formatBRL(vendido)} de {formatBRL(meta)} · {pct.toFixed(0)}%</div>
                          </>
                        ) : (
                          <div className="categoria-empty">{formatBRL(vendido)} vendidos esse mês · sem meta definida</div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {oportunidadesMeta.length > 0 && metaCalc.pct < 100 && (
                  <div className="oportunidades-box">
                    <div className="oportunidades-title">
                      Quem pode ajudar a bater a meta {avgTicket && <span className="oportunidades-soma">— selecionados: {formatBRL(somaOportunidades)}</span>}
                      <HelpTip
                        variant="on-dark"
                        label="Quem pode ajudar a bater a meta"
                        text="Lista clientes com carnê acabando (crédito libera de novo em breve), fazendo aniversário de compra (~1 ano, hora do upgrade) ou VIP com contato recente — os que têm mais chance de comprar de novo agora."
                      />
                    </div>
                    <div className="oportunidades-list">
                      {oportunidadesMeta.map(o => {
                        const excluido = oportunidadesExcluidas.has(o.cliente.id);
                        return (
                          <button
                            key={o.cliente.id}
                            className={`oportunidade-item ${excluido ? 'excluido' : ''}`}
                            onClick={() => toggleOportunidade(o.cliente.id)}
                          >
                            <span className="oportunidade-check">{excluido ? '' : <Check size={12} />}</span>
                            <span className="oportunidade-nome">{o.cliente.nome}</span>
                            <span className="oportunidade-motivo">{o.motivo}</span>
                            {avgTicket && <span className="oportunidade-valor mono">~{formatBRL(avgTicket)}</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                </>}
              </>
            ) : (
              <p className="meta-empty-msg">Define uma meta de vendas do mês pra acompanhar seu progresso aqui.</p>
            ))}
          </div>

          <div className="stats-row">
            <div className="stat-card"><div className="stat-num mono">{Math.round(statTotalAnim)}</div><div className="stat-label"><Users size={12} /> Total</div></div>
            <div className="stat-card warn"><div className="stat-num mono">{Math.round(statAcaoHojeAnim)}</div><div className="stat-label"><Zap size={12} /> Ação hoje</div></div>
            <div className="stat-card danger"><div className="stat-num mono">{Math.round(statAtrasadosAnim)}</div><div className="stat-label"><AlertTriangle size={12} /> Atrasados</div></div>
            <div className="stat-card gold"><div className="stat-num mono">{Math.round(statVipsAnim)}</div><div className="stat-label"><Star size={12} /> VIPs</div></div>
            <div className="stat-card danger"><div className="stat-num mono">{Math.round(statIncompletosAnim)}</div><div className="stat-label"><PhoneOff size={12} /> Incompletos</div></div>
          </div>

          {acaoDoDia.length > 0 && (
            <div className="acao-dia-section">
              <button className="acao-dia-header" onClick={() => setAcaoDoDiaOpen(o => !o)}>
                <span><Zap size={15} color="var(--gold)" /> Ação do Dia — {acaoDoDia.length} cliente{acaoDoDia.length > 1 ? 's' : ''} precisam de você</span>
                <ChevronDown size={16} style={{ transform: acaoDoDiaOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
              </button>
              {acaoDoDiaOpen && (
                <div className="acao-dia-list">
                  {acaoDoDia.map(({ cliente, motivo, icon: Icon, cor, script }) => (
                    <div key={cliente.id} className="acao-dia-item">
                      <Icon size={15} color={cor} />
                      <div className="acao-dia-texto">
                        <strong>{cliente.nome}</strong> — {motivo}
                      </div>
                      <a
                        className="mini-btn wa-mini"
                        href={waLinkWithText(cliente.telefone, script.build(cliente.nome, cliente.produto))}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => handleRegistrarContatoWhatsApp(cliente.id, script.label)}
                      >
                        <MessageCircle size={12} /> Chamar
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {lembretesDevidos.length > 0 && (
            <div className="tendencia-card">
              <div className="tendencia-title" style={{ marginBottom: 10 }}><Bell size={15} /> Lembretes ({lembretesDevidos.length})</div>
              <div className="duplicados-lista" style={{ marginTop: 0 }}>
                {lembretesDevidos.map(l => (
                  <div key={l.id} className="duplicado-item">
                    <div className="duplicado-info">
                      <span className="duplicado-nome">{l.texto}</span>
                      <span className="duplicado-status">{new Date(l.data_hora).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <div className="duplicado-actions">
                      <button type="button" className="duplicado-btn merge" onClick={() => handleConcluirLembrete(l.id)}>Concluído</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="home-nav">
            <button type="button" className="home-nav-item" onClick={() => goView('carteira')}><Users size={20} /><span className="home-nav-label">Clientes</span><span className="home-nav-count">{stats.total}</span></button>
            <button type="button" className="home-nav-item" onClick={() => goView('ofertas')}><ShoppingBag size={20} /><span className="home-nav-label">Ofertas</span><span className="home-nav-count">{ofertas.length}</span></button>
            <button type="button" className="home-nav-item" onClick={() => goView('loja')}><Store size={20} /><span className="home-nav-label">Listagem Loja</span></button>
            <button type="button" className="home-nav-item" onClick={() => goView('relatorios')}><BarChart3 size={20} /><span className="home-nav-label">Relatórios</span></button>
            <button type="button" className="home-nav-item" onClick={() => goView('incompletos')}><PhoneOff size={20} /><span className="home-nav-label">Cadastro incompleto</span>{cadastrosIncompletos.length > 0 && <span className="home-nav-count danger">{cadastrosIncompletos.length}</span>}</button>
            <button type="button" className="home-nav-item" onClick={() => goView('assistente')}><Handshake size={20} /><span className="home-nav-label">Parceira de Vendas</span><span className="home-nav-count">{listaAssistente.length}</span></button>
          </div>
          </>)}

          {view === 'ofertas' && (<>
          <div className="tendencia-card">
            <button type="button" className="tendencia-header tendencia-header-toggle" onClick={() => setOfertasOpen(o => !o)}>
              <div className="tendencia-title"><ShoppingBag size={15} /> Ofertas ({ofertas.length})</div>
              <ChevronDown size={16} style={{ transform: ofertasOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }} />
            </button>
            {ofertasOpen && (
              <div style={{ marginTop: 10 }}>
                <div className="oferta-form">
                  <input
                    placeholder="Produto (ex: Geladeira Brastemp 400L)"
                    value={novaOfertaProduto}
                    onChange={e => setNovaOfertaProduto(e.target.value)}
                  />
                  <input
                    placeholder="Link do Instagram"
                    value={novaOfertaLink}
                    onChange={e => setNovaOfertaLink(e.target.value)}
                  />
                  <input
                    placeholder="Observação (opcional)"
                    value={novaOfertaObs}
                    onChange={e => setNovaOfertaObs(e.target.value)}
                  />
                  <label className="oferta-file-label">
                    <input
                      type="file"
                      accept="image/*"
                      className="oferta-file-input"
                      onChange={e => handleNovaOfertaImagem(e.target.files?.[0] || null)}
                    />
                    {analisandoImagemOferta ? 'Analisando imagem...' : (novaOfertaImagem ? novaOfertaImagem.name : 'Anexar arte (opcional)')}
                  </label>
                  <button type="button" className="btn primary" disabled={enviandoOferta || analisandoImagemOferta} onClick={handleAddOferta}>
                    {enviandoOferta ? 'Enviando...' : (analisandoImagemOferta ? 'Lendo imagem...' : 'Adicionar oferta')}
                  </button>
                </div>

                {ofertas.length === 0 ? (
                  <div className="gerente-vendedor-vazio">Nenhuma oferta cadastrada ainda.</div>
                ) : (
                  ofertas.map(oferta => {
                    const compativeis = clientesCompativeisComOferta(oferta.produto);
                    const expandida = ofertaExpandida === oferta.id;
                    const editando = editandoOfertaId === oferta.id;
                    if (editando) {
                      return (
                        <div key={oferta.id} className="oferta-card">
                          <div className="oferta-form" style={{ padding: 12 }}>
                            <input
                              placeholder="Produto"
                              value={editOfertaProduto}
                              onChange={e => setEditOfertaProduto(e.target.value)}
                            />
                            <input
                              placeholder="Link do Instagram"
                              value={editOfertaLink}
                              onChange={e => setEditOfertaLink(e.target.value)}
                            />
                            <input
                              placeholder="Observação (opcional)"
                              value={editOfertaObs}
                              onChange={e => setEditOfertaObs(e.target.value)}
                            />
                            <label className="oferta-file-label">
                              <input
                                type="file"
                                accept="image/*"
                                className="oferta-file-input"
                                onChange={e => setEditOfertaImagem(e.target.files?.[0] || null)}
                              />
                              {editOfertaImagem ? editOfertaImagem.name : (oferta.imagem_url ? 'Trocar arte' : 'Anexar arte (opcional)')}
                            </label>
                            <button
                              type="button"
                              className="btn primary"
                              disabled={enviandoOferta}
                              onClick={() => handleSaveEditOferta(oferta.id, oferta.imagem_url)}
                            >
                              {enviandoOferta ? 'Salvando...' : 'Salvar'}
                            </button>
                            <button type="button" className="btn" onClick={handleCancelEditOferta}>Cancelar</button>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={oferta.id} className="oferta-card">
                        <div className="oferta-card-header" onClick={() => setOfertaExpandida(expandida ? null : oferta.id)}>
                          <div className="oferta-card-main">
                            {oferta.imagem_url && (
                              <img
                                src={oferta.imagem_url}
                                alt={oferta.produto}
                                className="oferta-thumb"
                                onClick={e => { e.stopPropagation(); window.open(oferta.imagem_url!, '_blank'); }}
                              />
                            )}
                            <div>
                              <div className="oferta-produto">{oferta.produto}</div>
                              {oferta.link && (
                                <a
                                  href={oferta.link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="oferta-link"
                                  onClick={e => e.stopPropagation()}
                                >
                                  Ver no Instagram
                                </a>
                              )}
                              {oferta.observacoes && <div className="oferta-obs">{oferta.observacoes}</div>}
                            </div>
                          </div>
                          <div className="oferta-card-actions">
                            <span className="usuario-badge">{compativeis.length} compatível{compativeis.length !== 1 ? 'eis' : ''}</span>
                            <button type="button" className="close-btn" onClick={e => { e.stopPropagation(); handleStartEditOferta(oferta); }}>
                              <Pencil size={14} />
                            </button>
                            <button type="button" className="close-btn" onClick={e => { e.stopPropagation(); setConfirmExcluir({ tipo: 'oferta', chave: oferta.id, label: oferta.produto }); }}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        {expandida && (
                          <div className="oferta-clientes">
                            {oferta.imagem_url && (
                              <button type="button" className="duplicado-btn merge" style={{ marginBottom: 10 }} onClick={() => baixarImagemOferta(oferta)}>
                                <Download size={12} /> Baixar imagem
                              </button>
                            )}
                            {compativeis.length > 0 && (
                              <>
                                <div className="oferta-clientes-title">Combina com:</div>
                                {compativeis.map(c => (
                                  <div key={c.id} className="duplicado-item">
                                    <div className="duplicado-info">
                                      <span className="duplicado-nome">{c.nome}</span>
                                      <span className="duplicado-status">{STATUS[c.status]?.label || c.status}</span>
                                    </div>
                                    <button type="button" className="duplicado-btn merge" onClick={() => enviarOfertaWhatsApp(oferta, c)}>
                                      <MessageCircle size={12} /> WhatsApp
                                    </button>
                                  </div>
                                ))}
                              </>
                            )}
                            <div className="oferta-outro-cliente">
                              <select
                                className="usuario-select"
                                value={ofertaClienteEscolhido[oferta.id] || ''}
                                onChange={e => setOfertaClienteEscolhido(prev => ({ ...prev, [oferta.id]: e.target.value }))}
                              >
                                <option value="">Enviar pra outro cliente...</option>
                                {clients.filter(c => !compativeis.some(cc => cc.id === c.id)).map(c => (
                                  <option key={c.id} value={c.id}>{c.nome}</option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="duplicado-btn merge"
                                disabled={!ofertaClienteEscolhido[oferta.id]}
                                onClick={() => {
                                  const cliente = clients.find(c => c.id === ofertaClienteEscolhido[oferta.id]);
                                  if (cliente) enviarOfertaWhatsApp(oferta, cliente);
                                }}
                              >
                                Enviar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
          <OfertasCatalogo
            clients={clients}
            catalogoUrl={CATALOGO_URL}
            compativeis={clientesCompativeisComOferta}
            enviarWhatsApp={(c, texto) => window.open(waLinkWithText(c.telefone, texto), '_blank')}
          />
          </>
          )}

          {view === 'loja' && (
          <div className="tendencia-card">
            <button type="button" className="tendencia-header tendencia-header-toggle" onClick={() => setListagemLojaOpen(o => !o)}>
              <div className="tendencia-title"><Users size={15} /> Listagem Loja</div>
              <ChevronDown size={16} style={{ transform: listagemLojaOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }} />
            </button>
            {listagemLojaOpen && (
              <div style={{ marginTop: 10 }}>
                <p className="gerente-vendedor-vazio" style={{ marginBottom: 8 }}>
                  Cola uma lista de leads (um por linha, no formato <code>nome;telefone;observação opcional</code> —
                  ex: de relatórios de indicação da loja) e importa tudo de uma vez como prospect.
                </p>
                <textarea
                  className="listagem-import-textarea"
                  rows={4}
                  placeholder={'Ex:\nJose da Silva;17999999999;indicado por Maria, conta 1175.208\nAna Paula;17988888888;'}
                  value={importLojaTexto}
                  onChange={e => setImportLojaTexto(e.target.value)}
                />
                <button type="button" className="btn primary" disabled={importandoLoja} onClick={handleImportarListaLoja}>
                  {importandoLoja ? 'Importando...' : 'Importar lista'}
                </button>
              </div>
            )}
          </div>

          )}

          {view === 'relatorios' && (<>
          <div className="tendencia-card">
            <button type="button" className="tendencia-header tendencia-header-toggle" onClick={() => setHistoricoMensalOpen(o => !o)}>
              <div className="tendencia-title"><TrendingUp size={15} /> Histórico Mensal</div>
              <ChevronDown size={16} style={{ transform: historicoMensalOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }} />
            </button>
            {historicoMensalOpen && (
              <div style={{ marginTop: 10 }}>
                <p className="gerente-vendedor-vazio" style={{ marginBottom: 8 }}>
                  Por padrão soma direto dos clientes cadastrados. Se algum mês não teve toda venda
                  lançada individualmente, dá pra ajustar o total manualmente.
                </p>
                <div className="duplicados-lista" style={{ marginTop: 0 }}>
                  {historicoMensal.map(h => {
                    const editando = editandoMesHistorico === h.mes;
                    const label = monthLabel(h.mes);
                    const labelCap = label.charAt(0).toUpperCase() + label.slice(1);
                    if (editando) {
                      return (
                        <div key={h.mes} className="oferta-form" style={{ padding: 10 }}>
                          <span style={{ alignSelf: 'center', fontSize: 13, fontWeight: 600 }}>{labelCap}</span>
                          <input
                            autoFocus
                            placeholder="Valor total (ex: 64000)"
                            value={valorHistoricoInput}
                            onChange={e => setValorHistoricoInput(e.target.value)}
                          />
                          <button type="button" className="btn primary" disabled={salvandoHistoricoMensal} onClick={handleSalvarHistoricoMensal}>
                            <Check size={13} /> {salvandoHistoricoMensal ? 'Salvando...' : 'Salvar'}
                          </button>
                          <button type="button" className="btn" onClick={() => setEditandoMesHistorico(null)}><X size={13} /></button>
                        </div>
                      );
                    }
                    return (
                      <div key={h.mes} className="duplicado-item">
                        <div className="duplicado-info">
                          <span className="duplicado-nome">{labelCap}</span>
                          <span className="duplicado-status mono">
                            {formatBRL(h.valor)}{h.manual ? ' · ajustado manualmente' : ''}
                          </span>
                        </div>
                        <div className="duplicado-actions">
                          <button type="button" className="duplicado-btn merge" onClick={() => handleStartEditHistoricoMensal(h.mes, h.valor)}>
                            <Pencil size={12} /> {h.manual ? 'Editar' : 'Ajustar'}
                          </button>
                          {h.manual && (
                            <button type="button" className="duplicado-btn" onClick={() => setConfirmExcluir({ tipo: 'historico', chave: h.mes, label: labelCap })}>
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {duplicadosVisiveis.length > 0 && (
            <div className="tendencia-card tendencia-card-alerta">
              <button type="button" className="tendencia-header tendencia-header-toggle" onClick={() => setDuplicadosOpen(o => !o)}>
                <div className="tendencia-title"><Users size={15} /> Possíveis duplicados ({duplicadosVisiveis.length})</div>
                <ChevronDown size={16} style={{ transform: duplicadosOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }} />
              </button>
              {duplicadosOpen && (
                <div className="duplicados-lista">
                  <p className="duplicados-hint">Mesmo telefone cadastrado num prospect e num cliente — provavelmente a mesma pessoa, convertida por fora sem usar o botão &quot;Converter em venda&quot;.</p>
                  {duplicadosVisiveis.map(({ prospect, cliente }) => (
                    <div key={prospect.id} className="duplicado-item">
                      <div className="duplicado-info">
                        <span className="duplicado-nome">{prospect.nome}</span>
                        <span className="duplicado-status">prospect</span>
                        <span aria-hidden="true">→</span>
                        <span className="duplicado-nome">{cliente.nome}</span>
                        <span className="duplicado-status">{STATUS[cliente.status]?.label || cliente.status}</span>
                      </div>
                      <div className="duplicado-actions">
                        <button type="button" className="duplicado-btn ignore" onClick={() => setDuplicadosIgnorados(prev => new Set(prev).add(prospect.id))}>Ignorar</button>
                        <button type="button" className="duplicado-btn merge" onClick={() => setConfirmMerge({ prospect, cliente })}>Mesclar</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {totalUltimos14 > 0 && (
            <div className="tendencia-card">
              <div className="tendencia-header">
                <div>
                  <div className="tendencia-title"><Activity size={15} /> Tendência — últimos 14 dias</div>
                  <div className="tendencia-total-big mono">{formatBRL(totalUltimos14)}</div>
                </div>
                {variacaoPeriodo !== null && (
                  <span className={`tendencia-badge ${variacaoPeriodo >= 0 ? 'up' : 'down'}`}>
                    {variacaoPeriodo >= 0 ? '▲' : '▼'} {Math.abs(Math.round(variacaoPeriodo))}%
                  </span>
                )}
              </div>
              <TendenciaChart data={vendasUltimos14} diaSelecionado={diaSelecionado} onDayClick={handleDayClick} />
              {diaSelecionado && (
                <div className="tendencia-dia-detalhe">
                  <div className="tendencia-dia-detalhe-header">
                    <span>Vendas de {weekdayAbbrev(diaSelecionado)} {diaSelecionado.slice(8, 10)}/{diaSelecionado.slice(5, 7)}</span>
                    <button type="button" onClick={() => setDiaSelecionado(null)}><X size={14} /></button>
                  </div>
                  {vendasDoDiaSelecionado.length === 0 ? (
                    <div className="tendencia-dia-vazio">Nenhuma venda registrada nesse dia.</div>
                  ) : (
                    vendasDoDiaSelecionado.map(c => (
                      <div key={c.id} className="tendencia-dia-item">
                        <span className="tendencia-dia-nome">{c.nome}</span>
                        <span className="tendencia-dia-produto">{c.produto || '—'}</span>
                        <span className="tendencia-dia-valor mono">{formatBRL(c.valor_total)}</span>
                        <button type="button" className="tendencia-dia-editar" onClick={() => openEdit(c)} title="Editar essa venda" aria-label={`Editar venda de ${c.nome}`}>
                          <Pencil size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
              {melhorDiaPeriodo && (
                <div className="tendencia-melhor-dia">
                  🏆 melhor dia: {weekdayAbbrev(melhorDiaPeriodo.iso)} {melhorDiaPeriodo.iso.slice(8, 10)}/{melhorDiaPeriodo.iso.slice(5, 7)} — {formatBRL(melhorDiaPeriodo.valor)}
                </div>
              )}
            </div>
          )}

          {conversao.totalHistorico > 0 && (
            <div className="tendencia-card">
              <div className="tendencia-header">
                <button type="button" className="tendencia-header-toggle" style={{ flex: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} onClick={() => setFunilOpen(o => !o)}>
                  <div className="tendencia-title"><Funnel size={15} /> Funil de conversão</div>
                  <ChevronDown size={16} style={{ transform: funilOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }} />
                </button>
                <HelpTip
                  label="Funil de conversão"
                  text="Mostra quantos prospects ainda estão em aberto e quantos você já converteu em venda, com a taxa histórica de conversão e o tempo médio até fechar negócio."
                />
              </div>
              {funilOpen && (
                <>
                  <div className="funil-row">
                    <div className="funil-stat">
                      <div className="funil-num mono">{conversao.aindaProspect}</div>
                      <div className="funil-label">Prospects em aberto</div>
                    </div>
                    <div className="funil-arrow">→</div>
                    <div className="funil-stat">
                      <div className="funil-num mono funil-num-gold">{conversao.convertidos}</div>
                      <div className="funil-label">Convertidos em venda</div>
                    </div>
                  </div>
                  {conversao.taxa !== null && (
                    <>
                      <div className="funil-track"><div className="funil-fill" style={{ width: `${conversao.taxa}%` }} /></div>
                      <div className="funil-pct mono">{conversao.taxa.toFixed(0)}% de taxa de conversão histórica</div>
                    </>
                  )}
                  {conversao.cicloMedio !== null && (
                    <div className="funil-ciclo mono">
                      ⏱ {conversao.cicloMedio.toFixed(1)} dias em média até converter
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {produtosMaisVendidos.length > 0 && (
            <div className="tendencia-card">
              <button type="button" className="tendencia-header tendencia-header-toggle" onClick={() => setProdutosOpen(o => !o)}>
                <div className="tendencia-title"><BarChart3 size={15} /> Produtos mais vendidos</div>
                <ChevronDown size={16} style={{ transform: produtosOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s ease' }} />
              </button>
              {produtosOpen && (
                <div className="produtos-ranking">
                  {produtosMaisVendidos.map((p, i) => {
                    const maiorCount = produtosMaisVendidos[0].count;
                    const pct = maiorCount > 0 ? (p.count / maiorCount) * 100 : 0;
                    return (
                      <div key={p.nome} className="produto-rank-row">
                        <span className="produto-rank-pos">{i + 1}º</span>
                        <div className="produto-rank-info">
                          <div className="produto-rank-top">
                            <span className="produto-rank-nome">{p.nome}</span>
                            <span className="produto-rank-count mono">{p.count}x</span>
                          </div>
                          <div className="produto-rank-track">
                            <div className="produto-rank-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          </>)}

          {view === 'incompletos' && cadastrosIncompletos.length > 0 && (
            <div className="acao-dia-section incompletos-section">
              <button className="acao-dia-header" onClick={() => setIncompletosOpen(o => !o)}>
                <span><PhoneOff size={15} color="var(--rust)" /> Cadastro incompleto — {cadastrosIncompletos.length} cliente{cadastrosIncompletos.length > 1 ? 's' : ''}</span>
                <ChevronDown size={16} style={{ transform: incompletosOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
              </button>
              {incompletosOpen && (
                <div className="acao-dia-list">
                  {cadastrosIncompletos.map(({ cliente, faltando }) => (
                    <div key={cliente.id} className="acao-dia-item">
                      <PhoneOff size={15} color="var(--rust)" />
                      <div className="acao-dia-texto">
                        <strong>{cliente.nome}</strong> — falta {faltando.join(' e ')}
                      </div>
                      <button type="button" className="mini-btn" onClick={() => openEdit(cliente)}>
                        <Pencil size={12} /> Completar
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {view === 'carteira' && (<>
          <div className="toolbar">
            <div className="search-box">
              <Search size={15} color="var(--ink-soft)" />
              <input placeholder="Buscar por nome, telefone ou produto" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <select className="sort-select" value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)}>
              <option value="termino">Carnê terminando</option>
              <option value="recente">Compra mais recente</option>
              <option value="nome">Nome (A-Z)</option>
            </select>
            <HelpTip
              label="Selos do cliente"
              text="🔥 Quente = contato nos últimos 15 dias · 🙂 Morno = até 45 dias · ❄️ Frio = mais de 45 dias sem contato. A estrela dourada marca os clientes VIP — os 20% com maior valor total de compra."
            />
            <button
              type="button"
              className="backup-btn"
              onClick={() => { setViewMode(v => v === 'lista' ? 'kanban' : 'lista'); if (selectionMode) toggleSelectionMode(); }}
            >
              {viewMode === 'lista' ? <><KanbanSquare size={13} /> Quadro</> : <><List size={13} /> Lista</>}
            </button>
            {viewMode === 'lista' && (
              <button type="button" className={`backup-btn ${selectionMode ? 'active' : ''}`} onClick={toggleSelectionMode}>
                <ListChecks size={13} /> {selectionMode ? 'Cancelar' : 'Selecionar'}
              </button>
            )}
          </div>

          {viewMode === 'lista' && (
            <div className="chip-row">
              <button className={`chip ${statusFilter === 'TODOS' ? 'active' : ''}`} onClick={() => setStatusFilter('TODOS')}>Todos</button>
              {STATUS_ORDER.map(k => (
                <button key={k} className={`chip ${statusFilter === k ? 'active' : ''}`} onClick={() => setStatusFilter(k)}>{STATUS[k].label}</button>
              ))}
              <button className={`chip ${origemLojaFiltro ? 'active' : ''}`} onClick={() => setOrigemLojaFiltro(o => !o)}>
                Indicados pela loja
              </button>
              {selectionMode && (
                <button className="chip" onClick={() => setSelectedIds(new Set(filtered.map(c => c.id)))}>
                  Selecionar todos ({filtered.length})
                </button>
              )}
            </div>
          )}

          {viewMode === 'kanban' ? (
            <div className="kanban-board">
              {STATUS_ORDER.map(status => (
                <div key={status} className="kanban-col" data-kanban-col={status}>
                  <div className="kanban-col-header">
                    <span>{STATUS[status].label}</span>
                    <span className="kanban-col-count mono">{kanbanColunas[status].length}</span>
                  </div>
                  <div className="kanban-col-list">
                    {kanbanColunas[status].length === 0 ? (
                      <div className="kanban-empty">Arraste um cliente pra cá</div>
                    ) : (
                      kanbanColunas[status].map(c => (
                        <KanbanCard key={c.id} c={c} onEdit={openEdit} onMove={handleKanbanMove} />
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">
              <h3>{clients.length === 0 ? 'Sua carteira está vazia' : 'Nenhum cliente com esse filtro'}</h3>
              <p>
                {clients.length === 0
                  ? 'Comece cadastrando o primeiro cliente que você atendeu.'
                  : 'Ninguém bateu com a combinação de busca e filtros ativos agora — tenta tirar algum filtro ou ajustar o termo buscado.'}
              </p>
            </div>
          ) : (
            <div className="list">
              {filtered.map(c => (
                <ClienteCard
                  key={c.id}
                  c={c}
                  onEdit={openEdit}
                  onDelete={(id) => setConfirmDelete(id)}
                  onMarcarContato={handleMarcarContato}
                  onConverter={openConverter}
                  indicadorNome={c.indicado_por ? (clienteById.get(c.indicado_por)?.nome ?? null) : null}
                  selectionMode={selectionMode}
                  selected={selectedIds.has(c.id)}
                  onToggleSelect={toggleSelected}
                  contato={contatosPorCliente.get(c.id)}
                  onEnviarScript={handleRegistrarContatoWhatsApp}
                />
              ))}
            </div>
          )}

          {selectionMode ? (
            selectedIds.size > 0 && (
              <div className="selection-bar">
                <span className="selection-bar-count">{selectedIds.size} selecionado{selectedIds.size > 1 ? 's' : ''}</span>
                <div className="selection-bar-actions">
                  <button type="button" className="btn-cancel" onClick={toggleSelectionMode}>Cancelar</button>
                  <button type="button" className="btn-disparo" onClick={abrirDisparoMassa}><Send size={13} /> Disparo em massa</button>
                  <button type="button" className="btn-confirm" onClick={handleMarcarContatoLote}><Check size={13} /> Marcar contato feito</button>
                </div>
              </div>
            )
          ) : (
            <>
              <button className="fab-secondary ripple-host" onClick={(e) => { ripple(e); openAdd('PROSPECT'); }}><Users size={16} /> Novo prospect</button>
              <button className="fab ripple-host" onClick={(e) => { ripple(e); openAdd(); }}><Plus size={18} /> Novo cliente</button>
            </>
          )}
          </>)}

          {view === 'assistente' && (
          <div className="assistente-view">
            <div className="chip-row parceira-abas">
              <button type="button" className={`chip${abaParceira === 'aquecimento' ? ' active' : ''}`} onClick={() => setAbaParceira('aquecimento')}>
                {listaAssistente.length > 0 ? `Aquecimento (${listaAssistente.length})` : 'Lista Prime'}
              </button>
              <button type="button" className={`chip${abaParceira === 'ofertas' ? ' active' : ''}`} onClick={() => setAbaParceira('ofertas')}>
                🎁 Ofertas{totalOfertasParceira !== null ? ` (${totalOfertasParceira})` : ''}
              </button>
            </div>
            {abaParceira === 'ofertas' ? (
              <ListaOfertasParceira
                clientes={enriched}
                catalogoUrl={CATALOGO_URL}
                waLink={waLinkWithText}
                registrarContato={(id, assunto) => { handleRegistrarContatoWhatsApp(id, assunto); }}
                onTotal={setTotalOfertasParceira}
              />
            ) : listaAssistente.length > 0 ? (
              <>
                <div className="assistente-intro">
                  <strong>Olá! 🎄 Esses são seus contatos de aquecimento.</strong>
                  <p>Toque em <b>Chamar</b> em cada pessoa — a mensagem já vem prontinha e sai do número do Felipe. Mande um por um, com calma. Quando essa lista zerar, libera a <b>Lista Prime</b> 🎁</p>
                </div>
                <div className="acao-dia-list">
                  {listaAssistente.map((c) => (
                    <div key={c.id} className="acao-dia-item">
                      <Snowflake size={15} color="var(--slate)" />
                      <div className="acao-dia-texto"><strong>{c.nome}</strong> — faz um tempo que não falamos</div>
                      <a
                        className="mini-btn wa-mini"
                        href={waLinkWithText(c.telefone, SCRIPTS.reativacao.build(c.nome, c.produto))}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => handleRegistrarContatoWhatsApp(c.id, 'Reativação (Natal)')}
                      >
                        <MessageCircle size={12} /> Chamar
                      </a>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="assistente-festa">
                  <div className="assistente-festa-emoji">🎉🦃</div>
                  <strong>Arrasou! Você zerou a lista de aquecimento!</strong>
                  <p>Agora é a <b>Lista Prime</b> — é daqui que sai o dinheiro do peru de Natal! Bora vender de verdade. 💪🎄</p>
                </div>
                {listaPrime.length === 0 ? (
                  <p className="assistente-vazio">Tudo em dia por aqui! Avisa o Felipe. 😊</p>
                ) : (
                  <div className="acao-dia-list">
                    {listaPrime.map(({ cliente, motivo, script }) => (
                      <div key={cliente.id} className="acao-dia-item">
                        <Star size={15} color="var(--gold)" />
                        <div className="acao-dia-texto"><strong>{cliente.nome}</strong> — {motivo}</div>
                        <a
                          className="mini-btn wa-mini"
                          href={waLinkWithText(cliente.telefone, script.build(cliente.nome, cliente.produto))}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => { marcarChamadoPrime(cliente.id); handleRegistrarContatoWhatsApp(cliente.id, script.label); }}
                        >
                          <MessageCircle size={12} /> Chamar
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          )}

          <AnimatePresence>
          {formOpen && (
            <motion.div key="form-overlay" className="modal-overlay" onClick={() => setFormOpen(false)} {...overlayMotion}>
              <motion.form key="form-modal" className="modal" onClick={e => e.stopPropagation()} onSubmit={handleSave} {...modalMotion}>
                <div className="modal-header">
                  <span className="modal-title">{form.id ? 'Editar cliente' : 'Novo cliente'}</span>
                  <div className="modal-header-actions">
                    {form.id && (
                      <button type="button" className="backup-btn" onClick={handleExportarDadosCliente} title="Exportar todos os dados desse cliente (LGPD)">
                        <Download size={13} /> Exportar dados
                      </button>
                    )}
                    <button type="button" className="close-btn" onClick={() => setFormOpen(false)}><X size={20} /></button>
                  </div>
                </div>
                <div className="form-sections">
                  <div className="form-section">
                    <div className="form-section-title">Contato</div>
                    <div className="form-grid">
                      <div className="form-field full">
                        <label>Nome *</label>
                        <input {...field('nome')} placeholder="Nome do cliente" required />
                      </div>
                      <div className="form-field">
                        <label>Telefone / WhatsApp</label>
                        <input {...field('telefone')} placeholder="(17) 99999-9999" />
                      </div>
                      <div className="form-field">
                        <label>Data de nascimento</label>
                        <input {...field('data_nascimento')} type="date" />
                      </div>
                      <div className="form-field">
                        <label>Indicado por</label>
                        <select {...field('indicado_por')}>
                          <option value="">Ninguém / veio sozinho</option>
                          {clients.filter(o => o.id !== form.id).map(o => (
                            <option key={o.id} value={o.id}>{o.nome}</option>
                          ))}
                        </select>
                      </div>
                      <div className="form-field">
                        <label>Origem (opcional)</label>
                        {mostrarOrigemComoTexto ? (
                          <div className="origem-nova-row">
                            <input {...field('origem')} placeholder="Ex: Indicado pela loja" autoFocus={origemNovaMode} />
                            {origensExistentes.length > 0 && (
                              <button type="button" className="origem-voltar-btn" onClick={() => setOrigemNovaMode(false)}>
                                Escolher da lista
                              </button>
                            )}
                          </div>
                        ) : (
                          <select
                            value={form.origem || ''}
                            onChange={e => {
                              if (e.target.value === '__nova__') { setOrigemNovaMode(true); setForm({ ...form, origem: '' }); }
                              else setForm({ ...form, origem: e.target.value || null });
                            }}
                          >
                            <option value="">Nenhuma</option>
                            {origensExistentes.map(o => <option key={o} value={o}>{o}</option>)}
                            <option value="__nova__">+ Criar nova origem...</option>
                          </select>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="form-section">
                    <div className="form-section-title">Compra</div>
                    <div className="form-grid">
                      <div className="form-field full">
                        <label>{isProspectForm ? 'Produtos de interesse' : 'Produtos'}</label>
                        <div className="tags-input-wrap">
                          <div className="tags-input">
                            {produtoItems.map(item => (
                              <span key={item} className="tag-chip">
                                {item}
                                <button type="button" onClick={() => removeProdutoItem(item)} aria-label={`Remover ${item}`}><X size={11} /></button>
                              </span>
                            ))}
                            <input
                              value={produtoDraft}
                              onChange={e => { setProdutoDraft(e.target.value); setProdutoSuggestOpen(true); }}
                              onFocus={() => setProdutoSuggestOpen(true)}
                              onKeyDown={e => {
                                if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addProdutoItem(); }
                                else if (e.key === 'Backspace' && !produtoDraft && produtoItems.length) removeProdutoItem(produtoItems[produtoItems.length - 1]);
                                else if (e.key === 'Escape') setProdutoSuggestOpen(false);
                              }}
                              onBlur={() => { setProdutoSuggestOpen(false); addProdutoItem(); }}
                              placeholder={produtoItems.length ? 'Adicionar outro...' : 'Painel TV, sofá, geladeira...'}
                              autoComplete="off"
                            />
                            <button type="button" className="tag-add-btn" onClick={() => addProdutoItem()} title="Adicionar produto"><Plus size={14} /></button>
                          </div>
                          {produtoSuggestOpen && produtoSugestoesFiltradas.length > 0 && (
                            <div className="produto-suggest-list">
                              {produtoSugestoesFiltradas.map(p => (
                                <button
                                  key={p}
                                  type="button"
                                  className="produto-suggest-item"
                                  onMouseDown={e => e.preventDefault()}
                                  onClick={() => { addProdutoItem(p); setProdutoSuggestOpen(false); }}
                                >
                                  {p}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="form-field">
                        <label>Status</label>
                        <select {...field('status')}>
                          {STATUS_ORDER.map(k => <option key={k} value={k}>{STATUS[k].label}</option>)}
                        </select>
                      </div>
                      {!isProspectForm && (
                        <>
                          <div className="form-field">
                            <label>Forma de pagamento</label>
                            <select {...field('forma_pagamento')}>
                              <option value="PARCELADO">Parcelado</option>
                              <option value="A_VISTA">À vista</option>
                            </select>
                          </div>
                          <div className="form-field">
                            <label>Valor total</label>
                            <input {...field('valor_total')} type="number" step="0.01" placeholder="0,00" />
                            <span className="form-field-hint">Use ponto pros centavos: 1500.00</span>
                          </div>
                          {form.forma_pagamento !== 'A_VISTA' && (
                            <>
                              <div className="form-field">
                                <label>Sinal (entrada)</label>
                                <input {...field('valor_sinal')} type="number" step="0.01" placeholder="0,00" />
                              </div>
                              <div className="form-field">
                                <label>Valor da parcela</label>
                                <input {...field('valor_parcela')} type="number" step="0.01" placeholder="0,00" />
                              </div>
                              <div className="form-field">
                                <label>Número de parcelas</label>
                                <input {...field('numero_parcelas')} type="number" min="1" placeholder="12" />
                              </div>
                              <div className="form-field">
                                <label>Dia de vencimento</label>
                                <input {...field('dia_vencimento')} type="number" min="1" max="31" placeholder="10" />
                              </div>
                            </>
                          )}
                          <div className="form-field">
                            <label>Data da compra</label>
                            <input {...field('data_compra')} type="date" />
                          </div>
                        </>
                      )}
                      {previewTermino && !isProspectForm && (
                        <div className="termino-preview">Término previsto do carnê: {previewTermino}</div>
                      )}
                    </div>
                  </div>

                  <div className="form-section">
                    <div className="form-section-title">Acompanhamento</div>
                    <div className="form-grid">
                      <div className="form-field">
                        <label>Próximo contato (opcional)</label>
                        <input {...field('proximo_contato')} type="date" />
                      </div>
                      <div className="form-field full">
                        <label>Observações</label>
                        <div className="obs-sugestoes">
                          {OBSERVACOES_SUGERIDAS.map(s => (
                            <button
                              key={s}
                              type="button"
                              className="obs-sugestao-chip"
                              onClick={() => addObservacaoSugerida(s)}
                            >
                              + {s}
                            </button>
                          ))}
                        </div>
                        <textarea {...field('observacoes')} placeholder="Preferências, combinados, detalhes da negociação..." />
                      </div>
                    </div>
                  </div>
                </div>

                {form.id && (
                  <div className="historico-box">
                    <div className="historico-title">Histórico de interações</div>
                    <div className="historico-add">
                      <textarea
                        value={novaNota}
                        onChange={e => setNovaNota(e.target.value)}
                        placeholder="O que foi combinado/falado com o cliente..."
                      />
                      <button type="button" className="btn ghost historico-add-btn" onClick={handleAddInteracao}>
                        <Plus size={14} /> Registrar
                      </button>
                    </div>
                    {interacoes.length === 0 ? (
                      <p className="historico-empty">Nenhuma interação registrada ainda.</p>
                    ) : (
                      <div className="historico-list">
                        {interacoes.map(i => (
                          <div key={i.id} className="historico-item">
                            <div className="historico-item-top">
                              <span className="historico-data mono">{formatDateBR(i.data)}</span>
                              <button type="button" className="historico-del" onClick={() => setConfirmExcluir({ tipo: 'interacao', chave: i.id, label: formatDateBR(i.data) })}><Trash2 size={12} /></button>
                            </div>
                            <div className="historico-nota">{i.nota}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="modal-actions">
                  <button type="button" className="btn ghost" onClick={() => setFormOpen(false)}>Cancelar</button>
                  <button type="submit" className="btn primary ripple-host" onClick={ripple}>Salvar</button>
                </div>
              </motion.form>
            </motion.div>
          )}
          </AnimatePresence>

          <AnimatePresence>
          {confirmDelete && (
            <motion.div key="confirm-overlay" className="modal-overlay" onClick={() => setConfirmDelete(null)} {...overlayMotion}>
              <motion.div key="confirm-modal" className="modal" style={{ maxWidth: 360 }} onClick={e => e.stopPropagation()} {...modalMotion}>
                <div className="modal-title" style={{ marginBottom: 10 }}>Excluir cliente?</div>
                <p style={{ color: 'var(--ink-soft)', fontSize: 13 }}>Essa ação não pode ser desfeita.</p>
                <div className="modal-actions">
                  <button className="btn ghost" onClick={() => setConfirmDelete(null)}>Cancelar</button>
                  <button className="btn danger" onClick={() => handleDelete(confirmDelete)}>Excluir</button>
                </div>
              </motion.div>
            </motion.div>
          )}
          </AnimatePresence>

          <ConfirmModal
            open={!!confirmExcluir}
            title={
              confirmExcluir?.tipo === 'historico' ? 'Excluir esse mês do histórico?'
              : confirmExcluir?.tipo === 'oferta' ? 'Excluir essa oferta?'
              : 'Excluir essa anotação?'
            }
            message={`"${confirmExcluir?.label}" — essa ação não pode ser desfeita.`}
            confirmLabel="Excluir"
            danger
            loading={excluindoConfirmado}
            onConfirm={confirmarExclusaoGenerica}
            onCancel={() => setConfirmExcluir(null)}
          />

          <AnimatePresence>
          {confirmMerge && (
            <motion.div key="merge-overlay" className="modal-overlay" onClick={() => setConfirmMerge(null)} {...overlayMotion}>
              <motion.div key="merge-modal" className="modal" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()} {...modalMotion}>
                <div className="modal-title" style={{ marginBottom: 10 }}>Mesclar duplicado?</div>
                <p style={{ color: 'var(--ink-soft)', fontSize: 13 }}>
                  O prospect <strong>{confirmMerge.prospect.nome}</strong> será removido e qualquer dado que faltar
                  em <strong>{confirmMerge.cliente.nome}</strong> (indicação, observações, aniversário) será copiado
                  pra lá. As anotações do prospect também são movidas, e o cliente passa a contar como
                  convertido nas métricas de funil. Essa ação não pode ser desfeita.
                </p>
                <div className="modal-actions">
                  <button className="btn ghost" onClick={() => setConfirmMerge(null)}>Cancelar</button>
                  <button className="btn danger" onClick={() => handleMergeDuplicado(confirmMerge.prospect, confirmMerge.cliente)}>Mesclar</button>
                </div>
              </motion.div>
            </motion.div>
          )}
          </AnimatePresence>

          <AnimatePresence>
          {relatorioOpen && (
            <motion.div key="relatorio-overlay" className="modal-overlay relatorio-modal-overlay" onClick={() => setRelatorioOpen(false)} {...overlayMotion}>
              <motion.div key="relatorio-modal" className="modal" onClick={e => e.stopPropagation()} {...modalMotion}>
                <div className="modal-header">
                  <span className="modal-title">Relatório mensal</span>
                  <div className="modal-header-actions">
                    <button type="button" className="backup-btn" onClick={() => window.print()}><Download size={13} /> Baixar PDF</button>
                    <button type="button" className="close-btn" onClick={() => setRelatorioOpen(false)}><X size={20} /></button>
                  </div>
                </div>

                <div className="relatorio-print">
                  <div className="relatorio-print-header">
                    <img src="/logo-lojas-cem.png" alt="Lojas CEM" className="relatorio-print-logo" />
                    <div>
                      <div className="relatorio-print-titulo">Relatório mensal — {monthLabel(relatorioMes)}</div>
                      <div className="relatorio-print-sub">{userNome || userEmail} · gerado em {new Date().toLocaleDateString('pt-BR')}</div>
                    </div>
                  </div>

                  <select className="sort-select relatorio-mes-select" value={relatorioMes} onChange={e => setRelatorioMes(e.target.value)}>
                    {mesesDisponiveis.map(mes => (
                      <option key={mes} value={mes}>{monthLabel(mes)}</option>
                    ))}
                  </select>

                  <div className="relatorio-stats">
                    <div className="relatorio-stat">
                      <div className="relatorio-stat-num mono">{formatBRL(relatorioData.vendas)}</div>
                      <div className="relatorio-stat-label">Total vendido</div>
                    </div>
                    <div className="relatorio-stat">
                      <div className="relatorio-stat-num mono">{formatBRL(relatorioData.comissao)}</div>
                      <div className="relatorio-stat-label">Comissão estimada</div>
                    </div>
                    <div className="relatorio-stat">
                      <div className="relatorio-stat-num mono">{relatorioData.clientesNovos}</div>
                      <div className="relatorio-stat-label">Clientes atendidos</div>
                    </div>
                    <div className="relatorio-stat">
                      <div className="relatorio-stat-num mono">{relatorioData.indicacoes}</div>
                      <div className="relatorio-stat-label">Vieram por indicação</div>
                    </div>
                  </div>

                  <div className="relatorio-categorias">
                    <div className="relatorio-categorias-title">Vendas por categoria</div>
                    {CATEGORIA_ORDEM.map(cat => (
                      <div key={cat} className="relatorio-categoria-row">
                        <span>{CATEGORIA_LABELS[cat]}</span>
                        <span className="mono">{formatBRL(relatorioData.categorias[cat])}</span>
                      </div>
                    ))}
                  </div>

                  {(relatorioProdutosMarcas.produtos.length > 0 || relatorioProdutosMarcas.marcas.length > 0) && (
                    <div className="relatorio-categorias">
                      <div className="relatorio-categorias-title">
                        Produtos do mês
                        <HelpTip label="Produtos e marcas" text="Clica num produto e/ou numa marca pra filtrar a lista de clientes do mês só com quem comprou aquilo. Clica de novo pra tirar o filtro." />
                      </div>
                      <div className="relatorio-chip-row">
                        <button type="button" className={`relatorio-chip ${!relatorioProdutoFiltro ? 'active' : ''}`} onClick={() => setRelatorioProdutoFiltro('')}>
                          Todos
                        </button>
                        {relatorioProdutosMarcas.produtos.map(p => (
                          <button
                            key={p.nome}
                            type="button"
                            className={`relatorio-chip ${relatorioProdutoFiltro === p.nome ? 'active' : ''}`}
                            onClick={() => setRelatorioProdutoFiltro(f => (f === p.nome ? '' : p.nome))}
                          >
                            {p.nome} <span className="mono">{p.count}</span>
                          </button>
                        ))}
                      </div>
                      {relatorioProdutosMarcas.marcas.length > 0 && (
                        <>
                          <div className="relatorio-categorias-title" style={{ marginTop: 12 }}>Marcas do mês</div>
                          <div className="relatorio-chip-row">
                            <button type="button" className={`relatorio-chip ${!relatorioMarcaFiltro ? 'active' : ''}`} onClick={() => setRelatorioMarcaFiltro('')}>
                              Todas
                            </button>
                            {relatorioProdutosMarcas.marcas.map(m => (
                              <button
                                key={m.nome}
                                type="button"
                                className={`relatorio-chip ${relatorioMarcaFiltro === m.nome ? 'active' : ''}`}
                                onClick={() => setRelatorioMarcaFiltro(f => (f === m.nome ? '' : m.nome))}
                              >
                                {m.nome} <span className="mono">{m.count}</span>
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {relatorioData.clientesDoMes.length > 0 && (
                    <div className="relatorio-clientes">
                      <div className="relatorio-categorias-title">
                        Clientes do mês ({relatorioClientesFiltrados.length}{relatorioClientesFiltrados.length !== relatorioData.clientesDoMes.length ? ` de ${relatorioData.clientesDoMes.length}` : ''})
                      </div>
                      {relatorioClientesFiltrados.length === 0 && (
                        <p className="gerente-vendedor-vazio">Ninguém comprou essa combinação de produto/marca esse mês.</p>
                      )}
                      <div className="relatorio-clientes-lista">
                        {relatorioClientesFiltrados.map(c => (
                          <div key={c.id} className="relatorio-cliente-card">
                            <div className="relatorio-cliente-top">
                              <span className="relatorio-cliente-nome">{c.nome}</span>
                              <span className="relatorio-cliente-status">{STATUS[c.status]?.label || c.status}</span>
                            </div>
                            <div className="relatorio-cliente-grid">
                              <span><strong>Telefone:</strong> {c.telefone || '—'}</span>
                              <span><strong>Produto:</strong> {c.produto || '—'}</span>
                              <span><strong>Pagamento:</strong> {FORMA_PAGAMENTO[c.forma_pagamento]?.label || c.forma_pagamento}</span>
                              <span><strong>Valor total:</strong> {formatBRL(c.valor_total)}</span>
                              {c.forma_pagamento !== 'A_VISTA' && (
                                <>
                                  <span><strong>Sinal:</strong> {formatBRL(c.valor_sinal)}</span>
                                  <span><strong>Parcela:</strong> {formatBRL(c.valor_parcela)}{c.numero_parcelas ? ` · ${c.numero_parcelas}x` : ''}</span>
                                  <span><strong>Vencimento:</strong> {c.dia_vencimento ? `dia ${c.dia_vencimento}` : '—'}</span>
                                </>
                              )}
                              <span><strong>Data da compra:</strong> {formatDateBR(c.data_compra)}</span>
                              <span><strong>Próximo contato:</strong> {formatDateBR(c.proximo_contato)}</span>
                              <span><strong>Último contato:</strong> {formatDateBR(c.ultimo_contato)}</span>
                              <span><strong>Nascimento:</strong> {formatDateBR(c.data_nascimento)}</span>
                              {c.indicado_por && (
                                <span><strong>Indicado por:</strong> {clienteById.get(c.indicado_por)?.nome ?? '—'}</span>
                              )}
                            </div>
                            {c.observacoes && <div className="relatorio-cliente-obs">&quot;{c.observacoes}&quot;</div>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="modal-actions">
                  <button type="button" className="btn ghost" onClick={() => setRelatorioOpen(false)}>Fechar</button>
                </div>
              </motion.div>
            </motion.div>
          )}
          </AnimatePresence>

          <AnimatePresence>
          {jarbasOpen && (
            <motion.div key="jarbas-overlay" className="modal-overlay" onClick={() => setJarbasOpen(false)} {...overlayMotion}>
              <motion.div key="jarbas-modal" className="modal jarbas-modal" onClick={e => e.stopPropagation()} {...modalMotion}>
                <div className="modal-header">
                  <span className="modal-title"><Bot size={18} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Jarbas</span>
                  <button type="button" className="close-btn" onClick={() => setJarbasOpen(false)}><X size={20} /></button>
                </div>
                <div className="jarbas-messages">
                  {jarbasMessages.length === 0 && (
                    <div className="jarbas-empty">
                      Pergunta sobre: <strong>motivação</strong>, <strong>prioridades de hoje</strong>, sua <strong>meta</strong>,
                      <strong> clientes atrasados</strong>, <strong>taxa de conversão</strong>, <strong>técnicas de fechamento</strong>,
                      <strong> objeções</strong> ou o método <strong>APONTE</strong>. Ele também <strong>age</strong> — pede pra criar um
                      lembrete ou avisa que já contatou alguém.
                    </div>
                  )}
                  {jarbasMessages.map((m, i) => (
                    <div key={i} className={`jarbas-msg ${m.role}`}>
                      {m.content}
                      {m.role === 'assistant' && m.acao && (
                        <div className="jarbas-acao-chip">
                          <Check size={11} /> {m.acao.tipo === 'lembrete' ? 'Lembrete criado' : 'Contato marcado'} — {m.acao.detalhe}
                        </div>
                      )}
                      {m.role === 'assistant' && !m.acao && (
                        salvandoLembreteIdx === i ? (
                          <div className="lembrete-picker">
                            <input
                              type="datetime-local"
                              value={lembreteDataHoraInput}
                              onChange={e => setLembreteDataHoraInput(e.target.value)}
                            />
                            <button type="button" className="lembrete-picker-btn confirmar" onClick={() => handleSalvarLembrete(m.content)}>Salvar</button>
                            <button type="button" className="lembrete-picker-btn cancelar" onClick={() => { setSalvandoLembreteIdx(null); setLembreteDataHoraInput(''); }}>Cancelar</button>
                          </div>
                        ) : (
                          <button type="button" className="salvar-lembrete-btn" onClick={() => setSalvandoLembreteIdx(i)}>
                            <Bell size={11} /> Salvar como lembrete
                          </button>
                        )
                      )}
                    </div>
                  ))}
                  {jarbasLoading && <div className="jarbas-loading">Jarbas está pensando...</div>}
                </div>
                <div className="jarbas-input-row">
                  <textarea
                    value={jarbasInput}
                    onChange={e => setJarbasInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendJarbasMessage(); } }}
                    placeholder="Pergunte algo pro Jarbas..."
                  />
                  <button type="button" className="btn primary jarbas-send-btn" onClick={sendJarbasMessage} disabled={jarbasLoading || !jarbasInput.trim()}>
                    <Send size={16} />
                  </button>
                </div>
                <p className="jarbas-disclaimer">
                  Suas perguntas e dados de clientes são enviados pra API do Google Gemini pra gerar as respostas.
                </p>
              </motion.div>
            </motion.div>
          )}
          </AnimatePresence>

          <AnimatePresence>
          {disparoOpen && (
            <motion.div key="disparo-overlay" className="modal-overlay" onClick={fecharDisparoMassa} {...overlayMotion}>
              <motion.div key="disparo-modal" className="modal disparo-modal" onClick={e => e.stopPropagation()} {...modalMotion}>
                <div className="modal-header">
                  <span className="modal-title"><Send size={18} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Disparo em massa</span>
                  <button type="button" className="close-btn" onClick={fecharDisparoMassa}><X size={20} /></button>
                </div>

                {disparoIndex >= disparoClientes.length ? (
                  <div className="disparo-summary">
                    <Check size={32} color="var(--gold)" />
                    <p>
                      <strong>{disparoEnviados.size}</strong> de {disparoClientes.length} mensagem{disparoClientes.length > 1 ? 's' : ''} enviada{disparoEnviados.size === 1 ? '' : 's'}.
                    </p>
                    <button type="button" className="btn primary" onClick={fecharDisparoMassa}>Concluir</button>
                  </div>
                ) : (
                  <>
                    <div className="disparo-progress">
                      <div className="disparo-progress-track">
                        <div className="disparo-progress-fill" style={{ width: `${(disparoIndex / disparoClientes.length) * 100}%` }} />
                      </div>
                      <span className="disparo-progress-label">
                        {disparoIndex + 1} de {disparoClientes.length} · {disparoEnviados.size} enviado{disparoEnviados.size === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="form-field full" style={{ marginBottom: 10 }}>
                      <label>Script</label>
                      <select value={disparoScriptKey} onChange={e => setDisparoScriptKey(e.target.value)}>
                        <option value="auto">Automático (recomendado)</option>
                        {['Cliente', 'Prospect', 'Indicado pela loja'].map(grupo => (
                          <optgroup key={grupo} label={grupo}>
                            {DISPARO_SCRIPT_OPTIONS.filter(o => o.group === grupo).map(o => (
                              <option key={o.key} value={o.key}>{o.label}</option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>

                    <div className="disparo-client">
                      <strong>{disparoClientes[disparoIndex]?.nome}</strong>
                      <span className="disparo-client-phone">{disparoClientes[disparoIndex]?.telefone}</span>
                    </div>

                    <div className="form-field full">
                      <label>Mensagem</label>
                      <textarea value={disparoMsg} onChange={e => setDisparoMsg(e.target.value)} rows={5} />
                    </div>

                    <div className="modal-actions">
                      <button type="button" className="btn ghost" disabled={disparoIndex === 0} onClick={() => setDisparoIndex(i => Math.max(0, i - 1))}>Voltar</button>
                      <button type="button" className="btn ghost" onClick={() => setDisparoIndex(i => i + 1)}>Pular</button>
                      <button type="button" className="btn primary" onClick={handleDisparoEnviar}><Send size={14} /> Enviar</button>
                    </div>
                  </>
                )}
              </motion.div>
            </motion.div>
          )}
          </AnimatePresence>

          <OnboardingTour open={tourOpen} onClose={fecharTour} />

          {toast && <div className="toast">{toast}</div>}
        </>
      )}
    </div>
  );
}
