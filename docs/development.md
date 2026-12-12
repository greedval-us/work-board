# Разработка Work Board

[Обзор проекта](../README.md) · [Руководство пользователя](guide.md) · [Архитектура](architecture.md) · [Участие в разработке](../CONTRIBUTING.md)

## Запуск из исходников

Для разработки и CI используйте **Node.js 24** из [`.nvmrc`](../.nvmrc) и npm.
В [`package.json`](../package.json) указана минимальная версия Node.js 22.13.0.
Выполняйте команды из корня репозитория.

> [!IMPORTANT]
> `npm run dev` и `npm start` используют общий профиль разработки `%APPDATA%\Work Board Dev`.
> При первом запуске создайте тестовую базу или откройте копию рабочей базы.
> Приложение запоминает выбор и при открытии может обновить схему выбранного файла.
> Отдельный профиль не создаёт копию SQLite автоматически.

Установленная и переносная версии сохраняют прежний профиль `%APPDATA%\Work Board`.
При запуске Electron с явным `--user-data-dir` приоритет имеет указанный каталог.
Автоматические проверки Electron используют собственные временные профили.

```sh
npm ci
npm run dev
```

`npm run dev` запускает Vite на `127.0.0.1:5173`, следит за изменениями preload и открывает Electron.
Изменения Vue подхватываются через HMR. После правок main или preload перезапустите `npm run dev`.
Чтобы при запуске открыть DevTools, задайте переменную `WORK_BOARD_DEVTOOLS` в PowerShell.

```powershell
$env:WORK_BOARD_DEVTOOLS = '1'
npm run dev
```

Для запуска с локальными ресурсами без сервера Vite выполните `npm start`.
Если при этом окно не открывается, проверьте, что в окружении нет `ELECTRON_RUN_AS_NODE=1`.
Этот флаг запускает Electron в режиме Node.js.

## Сборка для Windows

Собирайте приложение на современной Windows x64 с Node.js 24. После клонирования
выполните `npm ci`. При первой упаковке electron-builder может скачать дополнительные
инструменты. На компьютере пользователя отдельно устанавливать Node.js не нужно.

| Профиль | Установщик NSIS и portable | Каталог |
| --- | --- | --- |
| Windows 10/11 x64 | `Work Board Setup <версия>.exe` и `Work Board <версия>.exe` | `release/` |
| Windows 7 SP1, 8, 8.1 и 10 x86 | Те же имена с суффиксом `-win7-10-ia32` перед `.exe` | `release/legacy-win32/` |

Версия берётся из корневого `package.json`. Подпись Windows не настроена.
Для проверки системных уведомлений установите Work Board через **Setup** и разрешите уведомления
в Windows. Установщик создаёт ярлык в меню «Пуск» с идентификатором приложения.
В portable и при запуске из исходников доставка баннеров не гарантируется.
Подробнее об этом в [документации Electron](https://www.electronjs.org/docs/latest/tutorial/notifications#windows).

### Основная сборка x64

```powershell
npm run build:win -- --publish never
npm run test:package
```

[Основная конфигурация](../electron-builder.config.cjs) использует Electron 45.4.1
со встроенным `node:sqlite`. Пересборка нативного модуля SQLite не требуется.
В некоторых версиях Node.js при обращении к этому API появляется `ExperimentalWarning`.

### Сборка x86 для старых версий Windows

```powershell
npm run build:win:legacy -- --publish never
npm run test:package:legacy
npm run test:desktop:legacy
```

[Профиль x86](../electron-builder.legacy.config.cjs) использует Electron 22.3.27
(Node.js 16, Chromium 108) и `better-sqlite3` 9.6.0. [Поддержка Electron 22 завершена](https://www.electronjs.org/blog/windows-7-to-8-1-deprecation-notice).
На 64-разрядной Windows эта сборка работает через WOW64. Формат базы общий для обоих профилей.

Команда `npm run prepare:win:legacy` входит в сборку x86. Она собирает main в CommonJS
и подготавливает зависимости в `.cache/legacy-win32/app/`, включая бинарный модуль SQLite
для Electron ABI 110 / ia32. При обновлении общих зависимостей приложения синхронизируйте
[`packaging/legacy/package.json`](../packaging/legacy/package.json) и [его lockfile](../packaging/legacy/package-lock.json)
с корневым проектом.

### Что проверяется в пакетах

`npm run test:package` и `npm run test:package:legacy` проверяют содержимое ASAR, иконки и разрядность приложения.
Они запускают распакованную и переносную версии, сравнивают их файлы и проверяют SQLite и экспорт XLSX.
Запускайте эти команды после полной сборки соответствующего профиля, пока исходники и `build/` совпадают с пакетом.

`npm run test:desktop:legacy` запускает Electron x86 на машине сборки и сохраняет снимки
в `output/legacy-win32/`. Внешний вид и доставку уведомлений на Windows 7, 8 и 8.1
проверяйте отдельно на целевой системе.

## Команды и проверки

| Команда | Результат |
| --- | --- |
| `npm run build` | Собирает интерфейс и preload в `build/`. |
| `npm run pack:win` | Создаёт распакованное приложение в `release/win-unpacked/`. |
| `npm run icons` | Генерирует PNG, ICO и ICNS из [app.svg](../src/public/icons/app.svg). |
| `npm run check:repository` | Проверяет файлы в индексе Git на исключённые пути и признаки ключей доступа. |
| `npm run check:dependencies` | Выполняет `npm audit` для корневого проекта и профиля x86. |
| `npm run lint` | Проверяет JavaScript и Vue в `src/` с помощью ESLint. |
| `npm test` | Запускает файлы `*.test.js` в `tests/` через Node.js. |
| `npm run check` | Последовательно запускает ESLint, тесты и сборку клиента. |
| `npm run test:desktop` | Собирает клиент и выполняет все сценарии в Electron с временными профилями и базами. |
| `npm run test:desktop -- --dev` | Выполняет сценарии с временным сервером Vite. |

После изменения иконки выполните `npm run icons` до упаковки.
На этапе `afterPack` [windowsResources.mjs](../scripts/windowsResources.mjs) встраивает в EXE иконку и сведения о версии.

### Отдельные сценарии Electron

Для проверки годового календаря или отчётов о просрочке можно запустить только нужный сценарий.
Параметр `--scenario` можно повторять и сочетать с `--dev`.

```sh
npm run test:desktop -- --scenario=year-calendar
npm run test:desktop -- --scenario=overdue-reports
```

Если клиент уже собран и не менялся, запустите сценарий без повторной сборки
командой `node scripts/checkDesktop.mjs --scenario=year-calendar`.
Также доступны `startup` для проверки тем при запуске, `registry` для основных
пользовательских сценариев и `background` для трея и напоминаний в Windows.
Сценарий `background` подменяет системные уведомления тестовым адаптером.

Снимки экранов сохраняются в `output/`. Сценарий `registry` проверяет реестр и календарь
при размерах окна 1200×780, 1024×768, 720×640, 720×540 и 1440×900, включая месяц
с шестью неделями, управление фокусом и закрытие фильтров клавишей Escape.
Прозрачное тестовое окно скрыто с панели задач и пропускает щелчки мыши.
Chromium отрисовывает переходы, чтобы сценарий мог проверить промежуточные кадры,
быструю смену страниц и режим `prefers-reduced-motion`.
Остальные проверки описаны в [архитектуре](architecture.md#проверка).

## SQLite и миграции

Путь к базе хранится в `database-location.json` в папке текущего профиля `app.getPath('userData')`.
При отсутствии конфигурации Work Board ищет базу прежней установки в `userData/data/work-board.sqlite`.
Если выбранный файл пропал, укажите его заново. Приложение не создаёт пустую замену.

Добавляйте миграции в конец [migrations.js](../src/main/database/migrations.js).
При открытии Work Board обновляет схему до версии 14. Версия 13 переносит подтверждения
уведомлений в `notification_receipts`, а версия 14 архивирует старые отметки разовых задач.
Перед обновлением сохраните копию базы для возврата к предыдущей версии приложения.

Если у базы версии 1–10 после прерванной миграции отсутствует идентификатор Work Board,
выберите файл в «Настройки» → «Локальная база данных» → «Открыть».
Приложение сверяет схему, целостность данных и связи. При успешной проверке оно
восстанавливает идентификатор и применяет миграции в одной транзакции.
При отказе текущая база остаётся открытой.

Соединение использует WAL и внешние ключи. Соседние файлы `-wal` и `-shm` относятся
к SQLite. Если файл занят, Work Board до пяти секунд повторяет попытку начать транзакцию
для записи по запросу интерфейса. Во время записи и экспорта смена базы заблокирована. При переключении
проверяйте, что интерфейс сбрасывает фильтры и игнорирует ответы предыдущего соединения.
См. [жизненный цикл подключения](architecture.md#main) и [карту исходного кода](architecture.md#где-менять-код).

## GitHub Actions

| Процесс | Запуск | Артефакты |
| --- | --- | --- |
| [Windows CI](../.github/workflows/ci.yml) | Push, pull request или вручную | Снимки `smoke-screenshots-<run_id>` на 7 дней |
| [Build Windows artifacts](../.github/workflows/build-windows.yml) | Вручную | Установщики, portable и файлы `.blockmap` в `work-board-windows-<SHA>` на 14 дней |

Оба процесса проверяют состав репозитория, выполняют `npm ci`, `npm run check:dependencies`,
`npm run check` и `npm run test:desktop`. [Ручная сборка](https://github.com/greedval-us/work-board/actions/workflows/build-windows.yml)
дополнительно собирает и проверяет оба профиля с `--publish never`. Релиз создаётся отдельно.
Перед отправкой изменений проверьте `git status` и [правила работы с данными](../SECURITY.md).
