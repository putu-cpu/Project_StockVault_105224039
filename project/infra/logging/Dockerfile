FROM alpine:3.21

RUN apk add --no-cache rsyslog tzdata coreutils && \
    mkdir -p /var/log/central /etc/rsyslog.d && \
    chown -R root:root /var/log/central

COPY rsyslog.conf /etc/rsyslog.conf

EXPOSE 5514/tcp

CMD ["rsyslogd", "-n", "-f", "/etc/rsyslog.conf"]
