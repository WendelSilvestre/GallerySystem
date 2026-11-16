# Galeria local

Galeria de fotos e vídeos que roda 100% no seu computador.

## Como usar
1. Instale o Node.js 18.17 ou superior.
2. Na pasta do projeto, rode `npm install` (instala o `sharp`, que gera as miniaturas das fotos).
3. Edite o `.env` e aponte `GALLERY_PATH` para sua pasta (ex.: `../gallery` ou `D:\Videos`).
4. Rode `npm start` e abra http://localhost:3000.

## Miniaturas de vídeos (opcional)
Instale o ffmpeg (no Windows: `winget install Gyan.FFmpeg`, depois feche e abra o terminal). Sem ele, os vídeos ainda funcionam, mas sem capa pré-gerada.

## Como fica rápido
Ao iniciar, o servidor mede e cria miniaturas de tudo em segundo plano e guarda na pasta `.cache`. A primeira abertura de pastas grandes é mais lenta; depois fica instantâneo. Pode apagar `.cache` quando quiser.

## Atalhos no visualizador
`←` `→` navegam · `Espaço` play/pause · `Shift+←/→` volta/avança 10s · `[` `]` velocidade · `F` tela cheia · `Esc` fecha
