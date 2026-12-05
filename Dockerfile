# The API (ASP.NET Core + SQLite) as a container, for when the frontend is hosted on GitHub Pages.
# Build from the repository root:   docker build -t ldc-api .
# Run (see docs/deployment.md for every setting):
#   docker run -p 8080:8080 -v ldc-data:/data \
#     -e Admin__Email=you@example.com -e Admin__Password='a-strong-password' \
#     -e Cors__AllowedOrigins=https://<user>.github.io -e App__PublicUrl=https://<user>.github.io/<repository> \
#     ldc-api
# The database, data-protection keys and the email outbox live on the /data volume: mount persistent storage there,
# or every restart starts with an empty database and signs everyone out.

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY backend/src/LdcApp.Core/LdcApp.Core.csproj backend/src/LdcApp.Core/
COPY backend/src/LdcApp.Api/LdcApp.Api.csproj backend/src/LdcApp.Api/
RUN dotnet restore backend/src/LdcApp.Api/LdcApp.Api.csproj
COPY backend/src/ backend/src/
RUN dotnet publish backend/src/LdcApp.Api/LdcApp.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
# Seed content (papers, passages, lessons); found next to the application at /app/content.
COPY content/ ./content/
RUN mkdir -p /data && chown "$APP_UID" /data
ENV ASPNETCORE_HTTP_PORTS=8080 \
    ConnectionStrings__Sqlite="Data Source=/data/ldcapp.db" \
    DataProtection__KeysPath=/data/keys \
    Email__OutboxPath=/data/outbox
VOLUME /data
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "LdcApp.Api.dll"]
