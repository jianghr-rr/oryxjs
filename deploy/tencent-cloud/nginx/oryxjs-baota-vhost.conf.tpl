# oryxjs 宝塔面板 Nginx 反向代理安全基线模板（脱敏）
#
# 使用步骤：
# 1. 将 <your-domain> 解析到腾讯云 CVM，并在宝塔面板创建纯静态站点（域名填 <your-domain>）。
# 2. 在宝塔面板为站点申请 SSL 证书并开启「强制 HTTPS」。
# 3. 站点登录保护与访问控制已交由应用层 Better Auth（GitHub OAuth / 邮箱魔法链接）与可选 `AUTH_ALLOWED_EMAILS` 白名单接管，
#    请勿配置全站 HTTP Basic Auth（否则会拦截 `/login` 与 `/api/auth/callback/github`）。
# 4. 在宝塔站点「配置文件」的 HTTPS server 块中粘贴以下 location 片段（并确保无冲突的默认 location /），
#    保存后执行 nginx -t && nginx -s reload。

# 1. 屏蔽 Prometheus 内部指标端点公网访问（仅本机 127.0.0.1:3020/metrics 可采）
location = /metrics {
    return 403;
}

# 2. 反向代理到本机回环端口（由 Better Auth / 路由守卫接管私有路由与 API 鉴权）
location / {
    proxy_pass http://127.0.0.1:3020;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Request-ID $request_id;
    proxy_connect_timeout 10s;
    proxy_read_timeout 60s;
}
