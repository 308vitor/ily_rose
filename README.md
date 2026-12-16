# Rosa de "eu te amo"

Uma rosa 3D feita de ~6 mil frases em texto corrido (pétalas, caule e folhas) "eu te amo" em 111 idiomas. Português é o idioma principal
(aparece ~8x mais que os outros). Site estático: HTML + CSS + JS puro + three.js (já incluso em `vendor/`).
Sem build, sem npm, sem CDN.

## Rodar local

```bash
python3 -m http.server 8000     # ou: npx serve .
# abrir http://localhost:8000
```

(Precisa de servidor HTTP: abrir o `index.html` direto por `file://` não funciona com módulos ES.)

## Deploy

É só uma pasta estática. Qualquer um serve:

- **Vercel**: `vercel --prod` dentro da pasta (framework: "Other", sem build command, output = `.`)
- **Netlify**: arrastar a pasta em app.netlify.com/drop
- **GitHub Pages**: subir a pasta num repositório e ativar Pages na branch `main`

## Personalizar por link (a ideia de "enviar pra alguém")

Um único deploy serve para qualquer pessoa. O final da animação lê parâmetros do link:

```
https://seu-site.com/?para=Maria&de=Vitor&msg=Sua%20mensagem%20aqui
```

Sem parâmetros, mostra o texto padrão de `js/config.js`. Também dá pra gerar o link pelo botão
"personalizar" (aparece no final da animação) e tocar em "copiar link".
Os textos entram via `textContent` (sem HTML), então o link não injeta código.

## Estrutura

```
index.html          página + HUD
css/style.css       visual dos textos/botões
js/config.js        textos finais, quantidade de frases, duração
js/languages.js     a lista de idiomas (1 linha por idioma)
js/atlas.js         desenha todas as frases numa textura única
js/rose.js          gera as pétalas, caule, folhas e sorteia os idiomas
js/shaders.js       GLSL: pétalas calculadas na GPU (desabrochar) e palavras
js/main.js          cena, câmera, linha do tempo, toque/arrastar, voz, personalizar
vendor/             three.js r187 (MIT)
```

## Como funciona (resumo)

- **Pétalas**: 60 pétalas em espiral (ângulo de ouro, 137,5°), calculadas no vertex shader a partir de curvas paramétricas. `uBloom` (0 a 1) abre o botão pétala por pétala, com concha firme (beiradas levantadas), leve enrolar das bordas e "respiração".
- **Frases**: cada frase é uma instância (quadradinho recortado de uma textura única). Ficam em **texto corrido**: linhas da base até a ponta, mesma altura de letra (`WORD_H` em `js/rose.js`), frase atrás de frase. A quantidade sai do que cabe.
- **Vidro**: cada pétala (e o caule/folhas) tem uma malha fina de vidro quase transparente com véu rosado/verde, brilho de borda, fresnel e especular.
- **Passes de desenho** (em `js/main.js`): 1) profundidade do vidro (invisível) → 2) frases atrás do vidro, apagadas (`uThrough`) → 3) frases na frente → 4) reflexo do vidro, somado.
- A resolução se ajusta sozinha se o FPS cair.

## Interação

- Toque/clique na rosa: acende todas as palavras de um idioma sorteado, mostra o nome e a romanização e, se o aparelho tiver voz desse idioma, fala.
- Arrastar gira; pinça/rolagem dá zoom; parado, gira sozinha.
- "prefers-reduced-motion": pula a animação e vai direto para a rosa.

## Ferramentas de teste

`?t=12` começa a animação no segundo 12; `?freeze` renderiza só alguns quadros e para; `?hl=3` destaca o idioma de índice 3.

## Avisos honestos

- As frases foram escritas de memória por uma IA. Para idiomas menos comuns, vale uma conferida com falante nativo antes de mandar para alguém. Algumas variam com o gênero de quem fala (estão na forma "homem para mulher").
- Alguns aparelhos não têm fonte para certas escritas (birmanês, khmer, amárico etc.) e podem mostrar quadradinhos nessas palavras.
- Não foi testado em GPU de celular real (testei em navegador de teste com GL por software).
  A versão atual é pesada: ~470 mil vértices só no vidro das pétalas e as frases desenhadas duas vezes.
  Pontos para a revisão mobile: `SU/SV` da malha em `js/rose.js` (`buildBloom` e `buildStatic`),
  o passe de "frases atrás do vidro" em `js/main.js`, e `WORD_H` (letra maior = menos frases).
