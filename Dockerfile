FROM node:22-alpine

ENV NODE_ENV=production \
    KOTOBA_HOST=0.0.0.0 \
    KOTOBA_PORT=4173
WORKDIR /app

COPY --chown=node:node dist/ ./dist/
COPY --chown=node:node tools/serve.mjs tools/server.mjs ./tools/

USER node
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.KOTOBA_PORT+'/index.html').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "tools/serve.mjs"]
