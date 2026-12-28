FROM python:3.13-slim
WORKDIR /app
COPY main.py ./
COPY backend backend
COPY tests tests
COPY ui/web ui/web
RUN mkdir .private && chown 10001 .private
USER 10001
RUN python -m unittest tests.test_vault tests.test_imports tests.test_workspace tests.test_holdout
EXPOSE 8000
ENTRYPOINT ["python","main.py","--host","0.0.0.0"]
CMD ["--data-dir","/data"]
