# Sniper Duels Link

O Vercel hospeda a interface e encaminha `/api/*` ao backend aiohttp que roda
junto com o bot. O bot mantém a sessão autenticada do Sniper Duels e grava os
vínculos no mesmo arquivo usado pelos comandos.

## Requisitos

- Python e as dependências do bot, incluindo `aiohttp`.
- `Sniper-Duels-Link-Site` ao lado de `main.py` na pasta do bot.
- O bot online durante o processo de vinculação.
- Um túnel HTTPS até a porta local do backend, por exemplo Cloudflare Tunnel.

## Configuração do bot

Adicione ao `.env` do bot:

```env
LINKING_SESSION_SECRET=
LINKING_PUBLIC_URL=https://seu-site.vercel.app
LINKING_API_HOST=127.0.0.1
LINKING_API_PORT=8765
```

Gere um segredo forte para `LINKING_SESSION_SECRET` e não o publique. O bot
também precisa de `ROBLOX_KEY` para consultar a bio do perfil. Não são
necessárias credenciais OAuth do Discord: `/vincular` emite um ticket curto,
aleatório, de uso único e associado ao Discord que executou o comando.

## Configuração do Vercel

O projeto inclui funções para as rotas `/api/*`, que encaminham as chamadas ao
bot por meio do proxy em `lib/linking_proxy.js`. Configure a variável de
ambiente **server-side** `LINKING_API_ORIGIN` com a origem HTTPS do túnel, sem
caminho adicional, por exemplo:

```text
https://nome-do-tunel.example
```

Não exponha a porta local diretamente à Internet. O túnel deve encaminhar
`http://127.0.0.1:8765` para HTTPS. Para um teste temporário, Cloudflare Tunnel
pode gerar uma URL temporária; para uso contínuo, configure um túnel estável e
atualize `LINKING_API_ORIGIN` no Vercel quando necessário.

Defina `LINKING_PUBLIC_URL` como a URL pública exata do site Vercel e faça
redeploy do site após configurar suas variáveis. A rota proxy mantém o `Origin`
do site e encaminha cookies de sessão com segurança.

## Fluxo

1. A pessoa executa `/vincular`; o bot responde em mensagem privada com um link
   exclusivo, associado àquela conta Discord e válido por 15 minutos.
2. O site troca o ticket de uso único por uma sessão segura e pede o username
   Roblox, mostra o avatar e fornece o código temporário.
3. A pessoa adiciona o código à bio pública do Roblox pelo link de edição
   mostrado nessa etapa.
4. O site fornece o link de cadastro do Sniper Duels. Depois de criar o perfil,
   a pessoa volta e confirma; só então o bot consulta a bio, verifica o cadastro
   no Sniper Duels e salva o vínculo.
5. O site confirma que deu certo; a pessoa pode fechar a guia.

O inventário Roblox não precisa estar público. Tickets e tentativas ficam em
memória e deixam de valer se o bot reiniciar; nesse caso, execute `/vincular`
novamente.

## Demonstração visual

Abra `https://sniperduelssite.vercel.app/?demo=1` para percorrer a interface sem
ticket ou bot. A demonstração não consulta o username digitado nem grava
vínculos; ela mostra um avatar Roblox público de exemplo. O tema visual usa o
cenário enviado como referência, uma abertura breve pela luneta, hitmarkers,
notificações estilo killfeed e um cartão de operador verificado no sucesso.

Os avatares públicos são obtidos pela função Vercel `/api/avatar`, independente
do bot, e exibidos pelo endpoint de imagem da mesma origem `/api/avatar-image`
para evitar falhas de carregamento direto do CDN no navegador. As respostas
ficam em cache por cinco minutos. Na etapa de verificação, um tutorial ilustrado
mostra como abrir “Sobre”, colar o código e salvar a bio.
