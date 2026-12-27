# sources/

Исходные материалы храним локально, в репозиторий не добавляем.

Как достать каждый источник, описано в `context/sources.md`. Публичные репозитории
клонирует `pipeline/fetch-sources.sh`. Файлы с Google Drive агент скачивает сам через
Drive-коннектор.

Раскладка: `sources/<course>/<что-то понятное>/…`, например
`sources/common/vasyukov1/`, `sources/discrete/LN.pdf`, `sources/calculus/seminars/Семинар_1.pdf`.
