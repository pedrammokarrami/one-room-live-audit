FROM node:22-slim

WORKDIR /app
COPY . .

# The static room and the same-origin NVIDIA proxy (tools/serve.mjs). The
# NVIDIA key is never baked into the image: it arrives as the NVIDIA_API_KEY
# environment variable on the server.
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080
EXPOSE 8080

CMD ["node", "tools/serve.mjs"]
