FROM oven/bun:1-debian@sha256:5093ee12bc622d7a9bff71ead39a6f248e68d4161646ed6a208daa9464464709
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git jq ripgrep shfmt \
  && rm -rf /var/lib/apt/lists/*
ENV PATH=/root/.bun/bin:/usr/local/bin:/usr/bin:/bin
ARG CLAUDE_VERSION
RUN bun add --global --trust "@anthropic-ai/claude-code@${CLAUDE_VERSION%% *}" \
  && [ "$(claude --version)" = "${CLAUDE_VERSION}" ]
WORKDIR /work
