FROM mcr.microsoft.com/playwright:v1.59.1-noble

WORKDIR /tests

COPY package.json ./
RUN npm install --no-audit --no-fund

CMD ["npx", "playwright", "test"]
