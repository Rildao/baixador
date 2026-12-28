# Baixador

Baixador de vídeo, áudio e imagem para Windows, feito para quem edita. Você cola o
link, escolhe o trecho e o formato, e o arquivo já sai pronto para a timeline.

![Tela do Baixador com um vídeo do YouTube, trecho selecionado e formato MP4](docs/tela.png)

## O que ele faz

- **Baixa só o trecho que você precisa**, com corte no frame.
- **Entrega em formato de edição:** MP4 (H.264), MOV (ProRes 422), WEBM, WAV 48 kHz, MP3, M4A, JPG, PNG e thumbnail.
- **Respeita a qualidade escolhida**, até 4K quando o site oferece.
- **Baixa vídeo sem áudio**, para não ocupar trilha de som na timeline.
- **Baixa carrosséis**, deixando escolher quais imagens.
- **Tem fila e histórico**, e explica os erros em português.

| Site | Situação |
|---|---|
| YouTube | testado |
| Twitch (VODs) | testado |
| Kick (VODs) | testado |
| TikTok (vídeo e fotos) | testado; o site às vezes recusa e o app tenta de novo |
| Instagram (reels e carrosséis) | testado; costuma pedir login |
| Reddit | testado; costuma pedir login |
| Facebook | reconhecido, ainda não testado |
| X/Twitter | reconhecido, ainda não testado |

Playlists ainda não funcionam.

## Como usar

1. Baixe o `Baixador.zip` na aba [Releases](https://github.com/Rildao/baixador/releases).
2. Extraia numa pasta comum, como Documentos.
3. Abra o `Baixador.exe`. Não precisa instalar nada.

É para Windows 64 bits, testado no Windows 10.

O Windows deve mostrar "O Windows protegeu o computador", porque o app não tem
assinatura digital paga. Para abrir: **Mais informações → Executar assim mesmo**. Se
preferir não confiar no `.exe`, [rode pelo código](#rodar-pelo-código).

Quando um site parar de funcionar, clique em **Atualizar motores** no topo do app.

## Dá para confiar?

- **O zip é montado pelo GitHub**, não no computador de alguém: a receita está em
  [`release.yml`](.github/workflows/release.yml). Dá para conferir que o arquivo saiu deste código:
  `gh attestation verify Baixador.zip --repo Rildao/baixador`
- **Não tem servidor próprio, anúncio nem telemetria.** O app fala com o site do link
  que você colou (e os servidores de mídia dele), com a página de login quando você conecta uma conta
  e, quando você clica em "Atualizar motores", com as páginas oficiais do yt-dlp e do gallery-dl.

### O que acontece com o login

O login é opcional e só serve para conteúdo que o site não mostra sem conta.

- Você entra na **página do próprio site**, numa janela do app. O Baixador não lê nem guarda sua senha.
- O que fica salvo é a **sessão** (os cookies), em `%APPDATA%\Baixador`, no seu computador.
- Esses cookies **não são criptografados**. Quem copiar essa pasta pode conseguir entrar nas contas conectadas: não compartilhe.
- O app passa os cookies só para o yt-dlp e o gallery-dl, que rodam no seu computador.
- **Contas → Desconectar** apaga a sessão daquele site.
- Os sites podem limitar contas usadas com baixadores. Se isso preocupa, use uma conta secundária.

O código dessa parte está em [`src/app/accounts.js`](src/app/accounts.js).

## Rodar pelo código

Precisa do [Node.js](https://nodejs.org/) 22.12 ou mais novo e destas ferramentas:

```powershell
winget install yt-dlp.yt-dlp
winget install mikf.gallery-dl
winget install Gyan.FFmpeg
```

Depois, na pasta do projeto:

```powershell
npm ci
npm start
```

| Comando | O que faz |
|---|---|
| `npm test` | roda os testes automáticos |
| `npm run pack` | monta `dist/Baixador` e `dist/Baixador.zip` |
| `node scripts/try.js <link> mp4 1080 0:30-0:45` | baixa pelo terminal, sem a tela |

### Estrutura

```
src/engine/   motor: lê o link, baixa, corta, converte e cuida da fila
src/app/      contas conectadas e "Mostrar na pasta"
src/ui/       a tela
scripts/      montar o zip e testar pelo terminal
test/         testes automáticos
```

## Uso responsável

Baixe só o que é seu, o que tem licença livre ou o que você tem permissão para usar.
Respeite os direitos autorais e os termos de cada site. Este projeto não tem
vínculo com nenhum dos sites citados.

## Licença

O código do Baixador é [MIT](LICENSE). O zip leva junto Electron, yt-dlp, gallery-dl e
FFmpeg, cada um com a própria licença: veja [LICENCAS-DE-TERCEIROS.md](LICENCAS-DE-TERCEIROS.md).

O print acima usa *Big Buck Bunny*, © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
