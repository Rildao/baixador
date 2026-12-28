# Licenças de terceiros

A licença MIT deste repositório vale só para o código do Baixador. O zip pronto
leva junto programas de outros projetos, sem modificação, cada um com a própria
licença. O Baixador só executa esses programas; o código deles não faz parte do app.

| Programa | Para que serve | Licença | Código-fonte |
|---|---|---|---|
| [Electron](https://www.electronjs.org/) | roda a janela do app | MIT (e as do Chromium, em `LICENSES.chromium.html`) | https://github.com/electron/electron |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | lê e baixa vídeo e áudio | Unlicense; o `.exe` inclui componentes sob GPLv3+ | https://github.com/yt-dlp/yt-dlp |
| [gallery-dl](https://codeberg.org/mikf/gallery-dl) | lê carrosséis e imagens | GPLv2 | https://codeberg.org/mikf/gallery-dl |
| [FFmpeg](https://ffmpeg.org/) (`ffmpeg` e `ffprobe`) | corta e converte | GPLv3 (compilação "gpl") | https://github.com/FFmpeg/FFmpeg |

As versões exatas de cada programa ficam em `VERSOES.txt`, dentro do zip.
Os zips da aba Releases usam o FFmpeg compilado em
https://github.com/yt-dlp/FFmpeg-Builds, onde também estão as receitas de compilação.
O gallery-dl vem do Codeberg ou, se ele estiver fora do ar, de
https://github.com/gdl-org/builds, do mesmo projeto.

Textos das licenças: [GPLv2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.txt) ·
[GPLv3](https://www.gnu.org/licenses/gpl-3.0.txt) ·
[Unlicense](https://unlicense.org/)
