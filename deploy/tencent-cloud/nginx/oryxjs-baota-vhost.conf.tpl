# oryxjs 宝塔面板 Nginx 反向代理安全基线模板（脱敏）
#
# 使用步骤：
# 1. 将 <your-domain> 解析到腾讯云 CVM，并在宝塔面板创建纯静态站点（域名填 <your-domain>）。
# 2. 在宝塔面板为站点申请 SSL 证书并开启「强制 HTTPS」。
# 3. 生成 HTTP Basic Auth 凭据文件（切勿提交到 Git）：
#      sudo htpasswd -cB /www/server/panel/vhost/nginx/.htpasswd_oryxjs <admin_user>
#      sudo chmod 640 /www/server/panel/vhost/nginx/.htpasswd_oryxjs
#      sudo chown root:www /www/server/panel/vhost/nginx/.htpasswd_oryxjs
# 4. 在宝塔站点「配置文件」的 HTTPS server 块中粘贴以下 location 片段（并确保无冲突的默认 location /），
#    保存后执行 nginx -t && nginx -s reload。

# 1. 屏蔽 Prometheus 内部指标端点公网访问（仅本机 127.0.0.1:3020/metrics 可采）
location = /metrics {
    return 403;
}

# 2. 全站 HTTP Basic Auth + 反向代理到本机回环端口
location / {
    auth_basic "oryxjs Restricted Access";
    auth_basic_user_file /www/server/panel/vhost/nginx/.htpasswd_oryxjs;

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
