# Presence server only — deliberately NOT the whole repo. The city client is
# static on Vercel; this image carries the server, the small lib files it
# shares with the city's API (checking a shop's signed name, the shared lots'
# grid) and reading the record back, and one
# dependency, so it boots in well under a second when Fly wakes it for the
# first visitor. .dockerignore keeps everything else out of the build context.
FROM node:22-alpine

WORKDIR /app
COPY server/package.json ./server/package.json
RUN cd server && npm install --omit=dev --no-audit --no-fund

COPY lib/site-key.mjs lib/submitter-host.mjs lib/shared-lot.mjs lib/record.mjs lib/challenge.mjs ./lib/
COPY public/js/build-spaces.mjs ./public/js/
COPY server/presence.mjs server/blocks.mjs server/record.mjs ./server/

ENV PORT=8787
EXPOSE 8787
CMD ["node", "server/presence.mjs"]
