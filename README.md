<h1 align="center">
  <img src="src/public/icons/app-256.png" width="48" height="48" align="absmiddle" alt="">
  Work Board
</h1>

<p align="center">
  <strong>Поручения, сроки и личные задачи в одном календаре</strong><br>
  Приложение для Windows работает без интернета и хранит записи в выбранном вами файле SQLite.
</p>

<p align="center">
  <a href="#быстрый-старт">Быстрый старт</a> ·
  <a href="docs/guide.md">Руководство</a> ·
  <a href="docs/development.md#сборка-для-windows">Сборка для Windows</a> ·
  <a href="https://github.com/greedval-us/work-board/issues/new/choose">Обратная связь</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/calendar-dark.png">
  <img src="docs/screenshots/calendar-light.png" width="100%" alt="Календарь Work Board на декабрь. На 12 декабря назначены сводка за неделю, проверка графика отпусков и отправка протокола.">
</picture>

## Возможности

| Раздел | Что можно сделать |
| --- | --- |
| [Реестр контроля](docs/guide.md#реестр-контроля) | Назначить исполнителя, продлить срок и увидеть ближайшую проверку по каждому поручению. |
| [Планирование](docs/guide.md#планирование) | Разбить один документ на пункты со своими сроками и исполнителями. |
| [Календарь и задачи](docs/guide.md#календарь-и-задачи) | Открыть дела на день, перенести один повтор задачи или найти просроченные проверки за год. |
| [Напоминания](docs/guide.md#напоминания) | Получать уведомления о сроках на ближайшие три дня, делах на сегодня и просрочках. |
| [Аналитика](docs/guide.md#аналитика) | Выбрать исполнителя и перейти от сводки за период к конкретному поручению. |
| [Отчёты](docs/guide.md#отчёты) | Выгрузить реестр или список просрочек в Excel и подготовить контрольную карточку Ф‑21 в Word. |

## Быстрый старт

Для запуска из исходников установите Git и Node.js 24 с npm. `npm start` и `npm run dev`
используют отдельный [профиль разработки](docs/development.md#запуск-из-исходников).
Если вы уже работали с Work Board, для проверки новой версии откройте
[копию базы](docs/guide.md#резервная-копия).

```sh
git clone https://github.com/greedval-us/work-board.git
cd work-board
npm ci
npm start
```

**Для Windows 10/11 x64** команда `npm run build:win -- --publish never` создаёт установщик и portable-версию
в `release/`. Для системных уведомлений используйте установщик **Setup**.
[Инструкции по сборке x64 и x86](docs/development.md#сборка-для-windows).

### Первое поручение

1. В «Реестре контроля» нажмите **«Создать базу»** или откройте существующий файл Work Board.
2. Откройте **«Настройки» → «Справочники» → «Исполнители»** и добавьте исполнителя.
3. Вернитесь в реестр, нажмите **«Добавить указание»** и заполните поля со звёздочкой.
4. Нажмите **«Сохранить»** и выберите дату исполнения в календаре. Поручение появится в списке дел на этот день.

Для работы с планами включите **«Дополнительные возможности планирования»** в настройках.

## Разработка

[![Windows CI](https://github.com/greedval-us/work-board/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/greedval-us/work-board/actions/workflows/ci.yml)

Интерфейс написан на Vue 3 с Pinia и Tailwind CSS. Основной процесс Electron работает с SQLite и файлами.
Для разработки запустите `npm run dev`, для проверки кода, тестов и сборки — `npm run check`.

[Команды и проверки](docs/development.md#команды-и-проверки) · [Архитектура](docs/architecture.md) · [Участие в разработке](CONTRIBUTING.md) · [Безопасность](SECURITY.md)

Лицензия с открытым исходным кодом не предоставлена (`UNLICENSED`).
