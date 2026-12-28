FROM python:3.13-slim
WORKDIR /app
COPY *.py *.json ./
COPY web web
RUN mkdir .private && chown 10001 .private
USER 10001
RUN python -m unittest test_vault test_imports test_workspace test_holdout
EXPOSE 8000
ENTRYPOINT ["python","main.py","--host","0.0.0.0"]
CMD ["--data-dir","/data"]
