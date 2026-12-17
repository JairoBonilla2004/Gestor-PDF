FROM node:22-bookworm-slim AS visor
WORKDIR /v
RUN npm init -y >/dev/null && npm i --silent pdfjs-dist@4.10.38 node-forge@1.3.1
FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY publico /usr/share/nginx/html
COPY --from=visor /v/node_modules/pdfjs-dist/build/pdf.min.mjs /v/node_modules/pdfjs-dist/build/pdf.worker.min.mjs /usr/share/nginx/html/js/pdfjs/
COPY --from=visor /v/node_modules/node-forge/dist/forge.min.js /usr/share/nginx/html/js/forge.min.js
COPY --from=visor /v/node_modules/pdfjs-dist/standard_fonts /usr/share/nginx/html/js/pdfjs/standard_fonts
COPY --from=visor /v/node_modules/pdfjs-dist/cmaps /usr/share/nginx/html/js/pdfjs/cmaps
