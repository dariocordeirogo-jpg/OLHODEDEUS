# 👁 Olho de Deus

Globo terrestre 3D visto do espaço, com suas câmeras marcadas por localização, linhas
animadas descendo do espaço até cada ponto e indicador de status **online/offline**.

> ⚠️ **Uso responsável:** cadastre somente câmeras que são suas ou para as quais você tem
> autorização expressa do responsável. Acessar câmeras de terceiros — inclusive via senhas
> de fábrica — é crime (art. 154-A do Código Penal / Lei Geral de Proteção de Dados no Brasil;
> Computer Fraud and Abuse Act nos EUA). Este projeto **não** inclui varredura, quebra de
> senha ou acesso a dispositivos de terceiros.

## Stack

- **Backend:** Node.js + Express — cadastro de câmeras, verificação de disponibilidade via probe TCP na porta do stream (padrão RTSP 554).
- **Frontend:** [globe.gl](https://github.com/vasturiano/globe.gl) (three.js) — globo noturno, marcadores, arcos animados espaço→câmera e anéis de pulso.
- **Segurança:** senhas criptografadas em repouso (AES-256-GCM, chave gerada em `data/.key`) e nunca retornadas pela API.

## Como rodar

```bash
npm install
npm start
# abra http://localhost:3000
```

## Uso

1. Clique em **+ Câmera** e informe nome, latitude/longitude, URL do stream (ex.: `rtsp://192.168.1.10:554/stream1`) e, se houver, usuário/senha **da sua** câmera.
2. Clique em **⟳ Verificar** para checar a disponibilidade de todas as câmeras.
3. Clique num ponto do globo para ver detalhes, centralizar a visão ou excluir.

Marcadores: 🟢 verde = online · 🔴 vermelho = offline · 🟡 amarelo = não verificado.

## Integrando visualização de vídeo (próximos passos)

O status atual verifica apenas a conectividade. Para exibir o vídeo dentro do painel:

- [camera.ui](https://github.com/cameraui/camera.ui) — converte RTSP para WebRTC/RTSP/HLS com interface pronta; rode como serviço apontando para as suas câmeras e embuta o feed no painel de detalhes.
- [go2rtc](https://github.com/AlexxIT/go2rtc) — alternativa leve para RTSP → WebRTC/MSE.

## Câmeras públicas do mundo (dados abertos)

O botão **🌐 Públicas** carrega duas camadas de dados abertos:

- **Digitraffic · Finlândia** (~810 câmeras rodoviárias oficiais) — pontos ciano **com snapshot ao vivo**. Fonte: [digitraffic.fi](https://www.digitraffic.fi), licença CC BY 4.0.
- **OpenStreetMap** (mundo inteiro) — pontos lilás com câmeras públicas registradas na região visível do globo (consulta Overpass, limites de 60° por lado, cache de 10 min). Licença ODbL.

Estas são fontes **oficiais e abertas**. O projeto não agrega feeds obtidos sem autorização.

## Câmeras ao vivo do Brasil (YouTube)

Muitas câmeras públicas brasileiras (prefeituras, DERs, rodovias) transmitem ao vivo no
YouTube — e é assim que agregadores como [WebcamTaxi](https://www.webcamtaxi.com/en/brazil.html)
as exibem. Para vê-las no Olho de Deus:

1. Copie o link da live da câmera (ex.: `https://www.youtube.com/watch?v=...`)
2. **+ Câmera** → cole o link no campo **URL do stream** e informe a latitude/longitude
3. O painel reproduz o vídeo ao vivo com o **embed oficial do YouTube**

Use apenas lives oficiais/permitidas para incorporação (o embed do YouTube respeita as restrições do autor do vídeo).

## Referências (uso defensivo)

- [CamSniff](https://github.com/John0n1/CamSniff) — auditoria de câmeras **na sua própria rede**.
- [numenworld-ipcam](https://github.com/johndoe31415/numenworld-ipcam) — visualização de câmeras próprias em mapa.
- [camera.ui](https://github.com/cameraui/camera.ui) — servidor de vídeo para câmeras IP.

## API

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/cameras` | Lista câmeras (senhas nunca expostas) |
| POST | `/api/cameras` | Cadastra câmera `{name, lat, lng, url, username?, password?}` |
| DELETE | `/api/cameras/:id` | Remove câmera |
| POST | `/api/cameras/:id/check` | Verifica uma câmera |
| POST | `/api/check-all` | Verifica todas |
