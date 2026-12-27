# Как устроен раздел ejudge

На [странице ejudge](https://hse.nalinor.dev/ejudge/) студенты АиАЯ входят в свой аккаунт на `contest.solutions`, выбирают контест и решают задачи. Сайт конспектов встраивает [Better Judge](https://github.com/iamnalinor/better-judge) и добавляет особенности курса. Контесты, посылки и официальные результаты хранятся в ejudge.

## Где вносить изменения

Начни с действия пользователя. Если проблема проявляется только на курсе АиАЯ, сначала проверь адаптер ВШЭ. Если она воспроизводится и в обычном контесте на локальном стенде, проследи вызов до пакета Better Judge.

| Задача | С чего начать |
|---|---|
| Открытие раздела, прямая ссылка на задачу, возврат к лекции | [Маршрутизатор сайта](../web/src/app/router.tsx) подключает [маршруты контестов](../web/src/features/contests/routes.ts). [Оболочка](../web/src/features/contests/layout.tsx) и [экраны](../web/src/features/contests/screens.tsx) связывают их с интерфейсом сайта. |
| Список контестов, учебная группа, вариант, сроки, таблица группы | [Адаптер ВШЭ](../web/src/features/contests/hse-adapter/) читает страницы курса и дополняет данные ejudge. |
| Вход, выход, восстановление после перезагрузки или смены аккаунта | [app.ts](../web/src/features/contests/app.ts) создаёт приложение, подключает провайдер и синхронизирует вкладки. [saved-sessions.ts](../web/src/features/contests/saved-sessions.ts) проверяет сохранённый аккаунт, [catalog-cache.ts](../web/src/features/contests/catalog-cache.ts) хранит снимок каталога для конкретного пользователя. |
| Редактор, локальный запуск, отправка и вердикты | В Better Judge смотри `packages/ui` для общих экранов, `packages/runner` для запуска в браузере и `packages/provider-ejudge` для обмена с ejudge. В этом репозитории точка подключения — [app.ts](../web/src/features/contests/app.ts). |
| Проблемы с подключением | [transport.ts](../web/src/features/contests/transport.ts) связывает браузерный [wsproxy](../web/src/features/contests/wsproxy/README.md) с доступом через Turnstile. На сервере за соединение отвечает [реле](../backend/src/ejudge-relay/). |

Версия Better Judge закреплена в [web/package.json](../web/package.json) и [web/bun.lock](../web/bun.lock). Если читаешь исходники соседнего репозитория, сверь их с полем `release` в [better-judge-provenance.json](../web/better-judge-provenance.json). Ветка `main` пакета может быть новее версии на сайте. Порядок обновления описан в [документации выпуска](frontend-integrity.md#подготовка-выпуска).

## Как воспроизвести проблему локально

Для проверки входа и посылок используй тестовый аккаунт в Docker. Понадобятся Bun из [web/.bun-version](../web/.bun-version), Docker и доступ на чтение пакета Better Judge в GitHub Packages через `NODE_AUTH_TOKEN`. Для закрытого образа войди в `ghcr.io` с правом чтения пакета. Начни из корня репозитория.

```sh
(cd backend && bun install --frozen-lockfile)
cd web
bun install --frozen-lockfile
docker pull ghcr.io/iamnalinor/better-judge-ejudge:3.14.0
export STAND_EJUDGE_IMAGE=ghcr.io/iamnalinor/better-judge-ejudge:3.14.0
bun run dev:contests
```

[Скрипт стенда](../web/scripts/dev-contests.ts) готовит файлы для браузера и запускает ejudge, реле и Vite. Открой [локальный раздел](http://localhost:5173/ejudge/), войди как `bj-alice` с паролем `test-only-alice` и выбери BJ Full. Логи лежат в `web/.cache/contests-stand/`. Чтобы остановить стенд, выполни в `web/` команду `bun run dev:contests down`.

**Пример — на сайте пропал контест, а на стенде он виден.** На сайте каталог строится по странице `/hse/` на `contest.solutions`. Проверь загрузку в [streamCatalog](../web/src/features/contests/hse-adapter/hse-adapter.ts) и разбор полученного HTML в [parse-stream-page.ts](../web/src/features/contests/hse-adapter/parse-stream-page.ts). У Docker-стенда нет этих страниц, поэтому `hseAdapterEntry` в `app.ts` отключает источник каталога ВШЭ. Для такого сбоя нужен пример HTML в [тестах адаптера](../web/tests/features/contests/hse-adapter/). Успешный вход на стенде проверяет другую часть системы.

## Как проверить правку

Выбери сценарий, в котором проявлялась проблема. Команды для сайта запускаются из `web/`. Для браузерных тестов установи браузеры командой `bunx playwright install chromium webkit firefox`.

- **Данные курса и состояние приложения.** `bun run test tests/features/contests` запускает [тесты интеграции](../web/tests/features/contests/). При смене аккаунта проверь также вторую вкладку и возврат назад.
- **Навигация и восстановление сессии.** `bun run test:e2e contests-navigation.spec.ts contests-restore.spec.ts` проверяет переходы в Chromium, WebKit и Firefox без Docker.
- **Вход и отправка.** [Сценарии с Docker](../web/tests/e2e/contests-live/) запускаются через `bun run test:e2e:contests`. Укажи тот же `STAND_EJUDGE_IMAGE`, что и для стенда. Убедись, что «Запустить» показывает локальный результат без новой посылки, а после «Отправить» появляется посылка с вердиктом ejudge.
- **Загрузка страницы.** После правок маршрутов или редактора проверь прямой вход в задачу и обычное открытие лекции. За загрузкой Better Judge и Monaco следят `lecture-no-better-judge.spec.ts` и `contests-lazy-monaco.spec.ts`. При наличии `dist/offline-manifest.json` тесты переиспользуют сборку, поэтому после изменений обнови её через `bun run build`.
- **Реле.** Из `backend/` запусти `bun run test:relay`. [Описание реле](../backend/README.md#ejudge-websocket-relay) объясняет ограничения соединения и причины отказов.

## Как проверить доступ к данным

Проследи отдельно вход и отправку решения. В Better Judge запросы формирует `packages/provider-ejudge`. В браузере код страницы получает логин, пароль и исходник до шифрования. Сохранение пароля через `packages/auth/src/password-credential-store.ts` и восстановление сессии из хранилища браузера — разные механизмы.

В [Web Worker](../web/src/features/contests/wsproxy/worker.ts) библиотека libcurl.js устанавливает TLS до `contest.solutions` и проверяет сертификат. В Network виден WebSocket к `hse-api.nalinor.dev/v1/ejudge/ws/contest.solutions:443`. По этому адресу можно подтвердить маршрут. Проверку сертификата сверяй по реализации транспорта. Реле получает отдельную cookie доступа `hse_allowance`, видит адрес назначения, длительность и объём передачи. Данные запроса к ejudge идут внутри TLS.

Для проверки опубликованной версии запусти `bun web/scripts/integrity/verify.ts https://hse.nalinor.dev` из корня доверенной копии. [Аттестация и верификация фронтенда](frontend-integrity.md) связывают проверенные файлы с конкретным выпуском. В выводе раздели возможности реле, доступ к данным у кода страницы и возможность владельца опубликовать другой код в будущем. Укажи, что наблюдал на сайте, что установил по исходникам и что осталось непроверенным. В отчёт не включай пароли, токены, cookie, исходники решений и сырые сетевые дампы.
