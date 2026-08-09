# Deploy — VPS com Easypanel + Docker Compose

Este projeto é um app **TanStack Start (SSR)**. Para rodar fora do Lovable, o build
usa o preset **`node-server`** do Nitro (ativado por `BUILD_TARGET=node`), que gera um
servidor Node autossuficiente em `.output/server/index.mjs` (SSR + assets estáticos),
escutando na porta definida por `PORT` (padrão `3000`).

Arquivos relevantes:

- `Dockerfile` — build multi-stage (Node 22) → imagem só com o `.output`.
- `docker-compose.yml` — sobe o serviço `dashboard` na porta `3000`.
- `.dockerignore` — mantém o contexto de build enxuto.

---

## 1. Pré-requisito: enviar os arquivos para o Git

O Easypanel constrói a imagem a partir do repositório. Faça commit e push do
`Dockerfile`, `docker-compose.yml` e `.dockerignore`:

```bash
git add Dockerfile docker-compose.yml .dockerignore vite.config.ts DEPLOY.md
git commit -m "Adiciona deploy Docker (preset node-server) para Easypanel"
git push
```

---

## 2. Deploy no Easypanel (via Compose)

1. No Easypanel, abra o **Project** desejado → **+ Service** → **Compose**.
2. Em **Source**, selecione **GitHub** e aponte para o repositório/branch do projeto.
   - O `Dockerfile`/`docker-compose.yml` ficam na **raiz** do repositório, então o
     Build Path padrão (`/`) já funciona.
3. O Easypanel detecta o `docker-compose.yml` e faz o build do `Dockerfile`.
4. Clique em **Deploy**.

### Domínio e HTTPS

- Em **Domains**, adicione seu domínio e aponte para o serviço **`dashboard`** na
  porta **`3000`**. O Easypanel cuida do proxy reverso e do SSL (Let's Encrypt).

### Variáveis de ambiente

Defina em **Variáveis de Ambiente** no painel do serviço. Elas são repassadas ao
container pelo bloco `environment:` do `docker-compose.yml` — uma variável que não
estiver declarada lá **não chega ao app**, mesmo preenchida no painel.

| Variável | Obrigatória | Padrão | Descrição |
| --- | --- | --- | --- |
| `DATA_SOURCE` | não | `sheets` | `meta` (Marketing API) ou `sheets` (Stract) |
| `META_ACCESS_TOKEN` | com `meta` | — | token de system user, escopo `ads_read` |
| `META_AD_ACCOUNT_ID` | com `meta` | — | ID da conta (com ou sem `act_`) |
| `META_API_VERSION` | não | `v23.0` | versão da Graph API |
| `META_SINCE` | não | `2026-01-01` | data inicial da busca de insights |
| `SALES_DATABASE_URL` | não | — | banco do checkout (Supabase), **somente leitura** |
| `SHEETS_SPREADSHEET_ID` | não | planilha atual | só para apontar a outra planilha |
| `SHEETS_GID_*` | não | gids atuais | idem |
| `PORT` | não | `3000` | porta interna; se mudar, ajuste o domínio |

> **Nunca** use o prefixo `VITE_` para o token: variáveis `VITE_*` são embutidas no
> bundle do cliente e ficariam visíveis para qualquer visitante do site.

### Vendas reais (`SALES_DATABASE_URL`)

Liga os cards **Vendas totais (site)**, **Faturamento real** e o split
**anúncio × orgânico**. A Meta só reporta as compras que consegue atribuir a um
anúncio; estes cards mostram o total do negócio — o denominador honesto para
ler os KPIs de campanha ao lado.

Formato: `postgres://usuario:senha@host:5432/postgres` (o mesmo banco do
checkout). O app só executa `SELECT` em `orders`, e a leitura roda apenas no
servidor: a credencial nunca chega ao bundle do cliente.

Sem a variável os cards não aparecem e o resto do dashboard segue igual.

> Recomendado: em vez da credencial de administrador, criar um usuário de
> leitura dedicado no Postgres:
> `CREATE USER dashboard_ro WITH PASSWORD '...';`
> `GRANT SELECT ON orders TO dashboard_ro;`

A origem da venda vem do campo `fbc` gravado pelo checkout: preenchido = veio
de clique em anúncio do Meta, nulo = orgânico. Pedidos anteriores à captura
(ago/2026) entram como "sem origem rastreada" — nunca como orgânico, para não
inventar dado.

Exemplo para produção com a Meta API:

```
DATA_SOURCE=meta
META_ACCESS_TOKEN=<token do system user>
META_AD_ACCOUNT_ID=<id da conta de anuncios>
```

---

## 3. Alternativa: rodar manualmente na VPS

Se preferir subir direto pelo terminal da VPS (sem a UI do Easypanel):

```bash
# na pasta do projeto (onde está o docker-compose.yml)
docker compose up -d --build

# logs
docker compose logs -f

# parar
docker compose down
```

A aplicação ficará em `http://SEU_IP:3000`. Coloque um proxy (Nginx/Traefik/Easypanel)
na frente para domínio + HTTPS.

---

## 4. Teste local da imagem (opcional)

```bash
docker build -t wnbf-dashboard .
docker run --rm -p 3000:3000 -e PORT=3000 wnbf-dashboard
# abra http://localhost:3000
```

---

## Notas

- O build usa `npm install` (em vez de `npm ci`) para garantir os binários nativos
  corretos do Linux (ex.: `lightningcss` do Tailwind v4), independente da plataforma
  onde o `package-lock.json` foi gerado.
- O runtime é **somente JS** (o Nitro vendoriza o necessário em `.output`), então a
  imagem final é leve e não reinstala dependências.
- A fonte de dados é selecionada em runtime por `DATA_SOURCE` (ver
  `src/services/sheets.ts`). Com `meta`, o app consulta a Meta Marketing API
  direto; com `sheets`, lê a planilha alimentada pelo Stract.io. As duas
  produzem o mesmo `SheetsData`, então dá para alternar sem rebuild.
- Com `DATA_SOURCE=meta`, a primeira carga após o deploy leva ~40s (busca
  paginada completa); as seguintes vêm do cache de 15 min.
