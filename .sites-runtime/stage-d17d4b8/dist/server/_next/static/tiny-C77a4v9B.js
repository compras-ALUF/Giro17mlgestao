var e=`
BOMBER MAZZA
CALÇA MAZZA
VESTIDO SERENA
SAIA SERENA
MINI VESTIDO SERENA
VESTIDO INTERESTELAR
CORSET PORTO
CALÇA PORTO
COLETE PORTO
COLETE PORTO UNIFORME
CINTO CARDUME
CHOKER TAMBAQUI
CAMISETA PORTO
BODY BRUMA
BLUSA PORTO
BLUSA MERIDIANO
CALÇA MERIDIANO
MACACÃO MERIDIANO
CAMISA MERIDIANO
VESTIDO CAIS
BLAZER CAIS
BLAZER CAIS UNIFORME
CALÇA CAIS
CALÇA CAIS UNIFORME
CAMISA CARAVELA
REGATA BRUMA
MINI VESTIDO MERIDIANO
TOP CECI BOUCLÉ
VESTIDO CECI BOUCLÉ
VESTIDO SOLARE
BODY CECI BOUCLÉ
MACACÃO BOUCLÉ
CALÇA BOUCLÉ
SUETER ALUF
VESTIDO O TEMPO ESPECIAL
BOMBER MAPA
CALÇA MAPA
CALÇA CAPELA
CALÇA ACROBATA
BLAZER SARDI
CALÇA SARDI
CORSET SARDI
BLUSA SARDI
VESTIDO PECCI
VESTIDO NAVEGANTE
CORSET NAVEGANTE
COLETE NAVEGANTE
CALÇA NAVEGANTE
BOMBER NAVEGANTE
CAMISA BRISA
VESTIDO CARAVELA
VESTIDO SARDI
CAMISA SOLARE
TOP SOLARE
SAIA SOLARE
VESTIDO FABULA
BODY SOLARE
BODY SOLARE UNIFORME
CAMISA ATLAS
SAIA ATLAS
CALÇA ÂNCORA
MACACÃO ÂNCORA
VESTIDO ÂNCORA
CHOKER BRISA
VESTIDO BRISA
BLUSA BRISA
SAIA BRISA
CORSET ORLA
CALÇA ORLA
VESTIDO MARÉ
VESTIDO ORLA
VESTIDO VICTORIA
SAIA ILHA
MINI VESTIDO ILHA
MINI VESTIDO ALTER SEM MAQUETE
MINI SAIA ILHA
BLUSA ÂNCORA
BLUSA ILHA
CALÇA ILHA
BLUSA SOLARE
BLUSA BALSA
BODY BALSA
VESTIDO BALSA
SAIA BALSA
LEGGING BALSA
VESTIDO PROA
BODY LEME
MINI VESTIDO MADRE
BLUSA NAUTICO
CORSET NAUTICO
CALÇA NAUTICO
VESTIDO NAUTICO
MINI VESTIDO LEME
BLUSA LEME
CALÇA LEME
VESTIDO LEME
BLAZER MADRE
CALÇA MADRE
BLUSA MADRE
SHORTS MADRE
VESTIDO MADRE
MINI VESTIDO MAGNOLIA
VESTIDO MAGNOLIA
BLUSA TAMBAQUI
CALÇA TAMBAQUI
BLUSA CARAVELA
`;function t(e){return e.replace(/&#x20;|&nbsp;/gi,` `).normalize(`NFD`).replace(/[\u0300-\u036f]/g,``).replace(/[^A-Z0-9]+/gi,` `).trim().toUpperCase()}var n=e.trim().split(`
`).map(e=>e.trim()).filter(Boolean),r=new Map(n.map(e=>[t(e),e])),i=`OFF WHITE.OFF ALUF.ROSA SECO.P&B.MARINHO.TERRACOTA.PISTACHE.VERMELHO.BRILHANTE.MILITAR.MARFIM.DOURADO.INDIGO.PAPIRO.TABACO.ROYAL.PRATA.PRETO.CORAL.VINHO.COBRE.MENTA.JEANS.CAQUI.AZUL.BEGE.CRU`.split(`.`).map(e=>({color:e,normalized:t(e)})).sort((e,t)=>t.normalized.length-e.normalized.length),a=Array.from(r.keys()).sort((e,t)=>t.length-e.length);function o(e,t){let n=e.split(` `),r=t.split(` `),i=0;for(let e of r){let t=n.indexOf(e,i);if(t<0)return!1;i=t+1}return n[0]===r[0]}function s(e){let n=t(e),i=a.find(e=>o(n,e));return i?r.get(i)||i:null}function c(e){let n=t(e),s=a.find(e=>o(n,e));if(!s)return null;let c=n.split(` `),l=0;for(let e of s.split(` `)){let t=c.indexOf(e,l);t>=0&&(c[t]=``,l=t+1)}let u=c.filter(Boolean);for(;/^(?:XGG|GG|PP|P|M|G|U|3[2468]|4[02468]|5[0246])$/.test(u.at(-1)||``);)u.pop();let d=u.join(` `),f=i.find(({normalized:e})=>d===e||d.includes(e))?.color||`Sem cor`;return{product:r.get(s)||s,color:f}}function l(e){return s(e)!==null}var u={jardins:{label:`Jardins`,env:`TINY_TOKEN_JARDINS`},escritorio:{label:`Escritório`,env:`TINY_TOKEN_ESCRITORIO`},jk:{label:`JK`,env:`TINY_TOKEN_JK`}},d=[`aprovado`,`faturado`],f=[`PP`,`P`,`M`,`G`,`GG`,`XGG`],p=6e4,m=20,h=new Map,g=new Map,_=new Map,v=new Map,y=new Map,b=[`PRETO`,`BRANCO`,`OFF WHITE`,`OFFWHITE`,`CREME`,`BEGE`,`NUDE`,`MARROM`,`CARAMELO`,`VERMELHO`,`VINHO`,`ROSA`,`LARANJA`,`AMARELO`,`VERDE`,`AZUL`,`AZUL MARINHO`,`MARINHO`,`ROXO`,`LILAS`,`CINZA`,`PRATA`,`DOURADO`,`JEANS`,`ESTAMPADO`].sort((e,t)=>t.length-e.length);function x(e){return process.env[e]}function S(e){return e.retorno?.erros?.map(e=>e.erro).join(`; `)||`Falha na resposta do Tiny`}function C(e){return e.retorno?.status===`Erro`&&e.retorno.erros?.some(e=>e.erro.toLocaleLowerCase(`pt-BR`).includes(`não retornou registros`))}var w=e=>new Promise(t=>setTimeout(t,e));async function T(e,t,n){let r=(_.get(t)||Promise.resolve()).catch(()=>void 0).then(async()=>{let r=Math.max(0,(y.get(t)||0)-Date.now());r&&await w(r);let i=new URLSearchParams({token:t,formato:`JSON`,...n}),a=await fetch(`https://api.tiny.com.br/api2/${e}`,{method:`POST`,headers:{"content-type":`application/x-www-form-urlencoded;charset=UTF-8`},body:i}),o=Number(a.headers.get(`x-limit-api`));Number.isFinite(o)&&o>0&&v.set(t,o);let s=v.get(t)||m;if(y.set(t,Date.now()+Math.ceil(p/s*1.08)),!a.ok)throw Error(`Tiny respondeu com HTTP ${a.status}`);let c=await a.json();if(c.retorno?.status!==`OK`&&!(e===`pedidos.pesquisa.php`&&C(c)))throw Error(S(c));return c});return _.set(t,r.then(()=>void 0,()=>void 0)),r}async function E(e,t,n){let r=new Map;for(let i of d){let a=1,o=1;do{let s=await T(`pedidos.pesquisa.php`,e,{dataInicial:t,dataFinal:n,situacao:i,pagina:String(a)});for(let e of s.retorno?.pedidos||[]){let t=e.pedido;r.set(String(t.id),t)}o=Number(s.retorno?.numero_paginas||1),a+=1}while(a<=o)}return[...r.values()]}async function D(e,t){let n=[];for(let r of t){let t=await T(`pedido.obter.php`,e,{id:String(r.id)});t.retorno?.pedido&&n.push(t.retorno.pedido)}return n}function O(e){let t=new Date;return e===`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,`0`)}`?15*6e4:1440*6e4}function k(e){let n=t(e.ecommerce?.nomeEcommerce||``),r=t(e.ecommerce?.canalVenda||``);return n.includes(`DIZY`)||r.includes(`DIZY`)}async function A(e,t,n,r,i){let a=`${e}:${t}`,o=h.get(a);if(o&&o.expiresAt>Date.now())return{orders:o.orders,stale:!1};let s=g.get(a);s||(s=(async()=>{let o=await D(n,await E(n,r,i)),s=e===`escritorio`?o.filter(k):o;return h.set(a,{orders:s,expiresAt:Date.now()+O(t)}),s})(),g.set(a,s),s.finally(()=>g.delete(a)).catch(()=>void 0));try{return{orders:await s,stale:!1}}catch(e){if(o)return{orders:o.orders,stale:!0};throw e}}function j(e){return typeof e==`number`?e:e&&Number(String(e).replace(`,`,`.`))||0}function M(e){return t(`${e.info_adicional||``} ${e.descricao||``} ${e.codigo||``}`).match(/(?:^| )(XGG|GG|PP|P|M|G|U|3[2468]|4[02468]|5[0246])(?: |$)/)?.[1]||null}function N(e){let n=t(`${e.info_adicional||``} ${e.descricao||``}`);return b.find(e=>n.includes(` ${e} `)||n.endsWith(` ${e}`))||null}function P(e){let n=e.replace(/\s*-\s*(?:XGG|GG|PP|P|M|G|U|3[2468]|4[02468]|5[0246])\s*$/i,``).trim(),r=t(n),i=b.find(e=>r.endsWith(` ${e}`));return i&&(n=n.slice(0,n.length-i.length).trim()),n}function F(e,n,r){let i=0,a=0,o=new Set,s=new Map,c=[],u=[],d=new Map,p=new Map;for(let e of n)for(let n of e.itens||[]){let m=n.item,h=m.descricao||`Produto sem descrição`;if(r===`17`&&!l(h))continue;let g=j(m.quantidade),_=g*j(m.valor_unitario);if(g<=0)continue;a+=g,i+=_,o.add(String(e.id));let v=P(h),y=s.get(v)||{quantity:0,revenue:0};y.quantity+=g,y.revenue+=_,s.set(v,y);let b=M(m);if(b)for(let e=0;e<g;e+=1)/^\d+$/.test(b)?c.push(Number(b)):f.includes(b)&&u.push(f.indexOf(b));let x=N(m);x&&d.set(x,(d.get(x)||0)+g);let S=e.nome_vendedor?.trim()||`Sem vendedor informado`,C=t(S),w=p.get(C)||{name:S,pieces:0,revenue:0,orderIds:new Set};w.pieces+=g,w.revenue+=_,w.orderIds.add(String(e.id)),p.set(C,w)}return{store:e,revenue:i,pieces:a,orders:o.size,products:s,numericSizes:c,letterSizes:u,colors:d,sellers:p}}async function I(e,t,n){let[r,i]=e.split(`-`).map(Number);if(!r||!i||i<1||i>12)throw Error(`Mês inválido`);let a=new Date(r,i,0).getDate(),o=`01/${String(i).padStart(2,`0`)}/${r}`,s=`${String(a).padStart(2,`0`)}/${String(i).padStart(2,`0`)}/${r}`,c=Object.keys(u).filter(e=>t===`all`||e===t),l=[],d=await Promise.all(c.map(async t=>{let r=u[t],i=x(r.env);if(!i)throw Error(`A integração da loja ${r.label} ainda não foi configurada.`);try{let a=await A(t,e,i,o,s);return a.stale&&l.push(`${r.label}: exibindo a última atualização salva enquanto o Tiny se recupera`),F(t,a.orders,n)}catch(e){return l.push(`${r.label}: ${e instanceof Error?e.message:`erro de integração`}`),F(t,[],n)}})),p=d.reduce((e,t)=>e+t.revenue,0),m=d.reduce((e,t)=>e+t.pieces,0),h=d.reduce((e,t)=>e+t.orders,0),g=d.flatMap(e=>e.numericSizes),_=d.flatMap(e=>e.letterSizes),v=g.length?Math.round(g.reduce((e,t)=>e+t,0)/g.length):null,y=_.length?Math.round(_.reduce((e,t)=>e+t,0)/_.length):-1,b=new Map,S=new Map,C=new Map;for(let e of d){for(let[t,n]of e.colors)b.set(t,(b.get(t)||0)+n);for(let[t,n]of e.products){let e=S.get(t)||{quantity:0,revenue:0};e.quantity+=n.quantity,e.revenue+=n.revenue,S.set(t,e)}for(let[t,n]of e.sellers){let e=C.get(t)||{name:n.name,pieces:0,revenue:0,orders:0};e.pieces+=n.pieces,e.revenue+=n.revenue,e.orders+=n.orderIds.size,C.set(t,e)}}let w=[...b.entries()].sort((e,t)=>t[1]-e[1])[0]?.[0]||`Não informada`,T=[...S.entries()].map(([e,t])=>({...t,name:e,share:m?t.quantity/m*100:0})).sort((e,t)=>t.quantity-e.quantity).slice(0,8),E=d.map(e=>({store:e.store,label:u[e.store].label,revenue:e.revenue,pieces:e.pieces,orders:e.orders})),D=[...C.values()].sort((e,t)=>t.revenue-e.revenue||t.pieces-e.pieces),O=new Intl.DateTimeFormat(`pt-BR`,{month:`long`,year:`numeric`}).format(new Date(r,i-1,1));return{summary:{totalSold:p,piecesSold:m,averageSize:g.length>=_.length&&v?String(v):y>=0?f[y]:`—`,averageTicket:h?p/h:0,topColor:w,orders:h},products:T,stores:E,sellers:D,updatedAt:new Date().toISOString(),periodLabel:O,collectionLabel:n===`17`?`Coleção 17`:`Todas as coleções`,warnings:l.length?l:void 0}}async function L(e,n,r,i){let a=[],o=u[e],s=x(o.env);if(!s)throw Error(`A integração da loja ${o.label} ainda não foi configurada.`);let c=await A(e,n,s,r,i);return c.stale&&a.push(`${o.label}: usando a última atualização salva para ${n}`),{events:c.orders.flatMap(n=>{let[r,i,a]=String(n.data_pedido||``).split(`/`).map(Number),o=new Date(a,i-1,r);return!r||!i||!a||Number.isNaN(o.getTime())?[]:(n.itens||[]).flatMap(n=>{let r=n.item,i=j(r.quantidade);return i<=0||!r.descricao?[]:[{store:e,productKey:t(r.descricao),date:o,quantity:i,revenue:i*j(r.valor_unitario)}]})}),warnings:a}}export{t as a,c as i,I as n,L as r,P as t};