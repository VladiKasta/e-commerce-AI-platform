from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
pdfmetrics.registerFont(TTFont('Arial','/System/Library/Fonts/Supplemental/Arial.ttf'))
pdfmetrics.registerFont(TTFont('Bold','/System/Library/Fonts/Supplemental/Arial Bold.ttf'))
pdfmetrics.registerFont(TTFont('Mono','/System/Library/Fonts/Supplemental/Courier New.ttf'))
c=canvas.Canvas('output/pdf/production-deployment.pdf',pagesize=(595.28,841.89));c.setTitle('Production: пошаговое развертывание')
y=0
def line(t,size=10,font='Arial',step=14):
 global y
 c.setFillColor(HexColor('#243247'));c.setFont(font,size);c.drawString(38,y,t);y-=step

def heading(t):
 global y
 y-=8;line(t,12,'Bold',20)
def code(t):
 global y
 lines=t.strip('\n').split('\n'); h=len(lines)*12
 c.setFillColor(HexColor('#f0f3f7'));c.roundRect(34,y-h-3,527,h+10,4,fill=1,stroke=0)
 for s in lines:
  assert pdfmetrics.stringWidth(s,'Mono',8.7)<515,s
  line(s,8,'Mono',12)
 y-=8

def page(n,subtitle):
 global y
 y=797;line('Production: новый магазин',21,'Bold',27);line(subtitle,10,step=23)
 c.setFont('Arial',8);c.setFillColor(HexColor('#68758a'));c.drawString(38,24,'eCommerce Starter Kit • 22.12.2026 • На основе docs/production.md');c.drawRightString(557,24,f'{n} / 2')
def end():
 assert y>43,y
 c.showPage()
page(1,'Установка через make install-prod • Новый пустой магазин')
line('Команды выполняйте на VPS в Bash, из отдельной чистой копии релиза.')
line('Для переноса существующего магазина используйте docs/backup.md.')
heading('1. Проверить инструменты и домены')
line('Нужны Git, Make, Node.js ≥22.23.4, Docker Engine + Compose v2/BuildKit и curl.')
code('''node --version
docker info >/dev/null
docker compose version
make --version
curl --version''')
line('DNS двух разных доменов (витрина и API) должен указывать на VPS.')
line('Порты 80/443 свободны. Firewall: SSH оператору, публично только 80/443.')
heading('2. Получить чистую копию проекта')
line('Замените URL и тег на релиз, в котором уже есть make install-prod.')
code('''git clone --branch <release-tag> <repository-url> shop-production
cd shop-production''')
line('Не создавайте .env заранее и не копируйте конфигурацию рабочего магазина.')
line('Compose, секреты и учетная запись будут подготовлены установщиком.')
heading('3. Подготовить HTTPS и каталоги файлов')
line('Заранее получите доверенный сертификат с SAN обоих доменов.')
line('Подставьте пути к полной цепочке и соответствующему ключу без пароля:')
code('''mkdir -p tls backend/static backend/private
install -m 644 /path/to/fullchain.pem tls/fullchain.pem
install -m 600 /path/to/privkey.pem tls/privkey.pem''')
line('На Linux дайте приложению (UID/GID 1000) доступ к каталогам файлов:')
code('''sudo chown -R 1000:1000 backend/static backend/private
sudo chmod -R u+rwX,go-rwx backend/static backend/private''')
line('Выпуск и продление сертификата настраиваются оператором отдельно.')
heading('4. Запустить установку')
code('make install-prod')
line('Введите по запросу:')
line('• уникальное имя Docker-проекта: shop-production; метку релиза: v1-001;')
line('• название магазина; URL: https://shop.example.com и https://api.example.com;')
line('• источник контента: local (файлы релиза) или medusa (контент через Admin);')
line('• email администратора и пароль 12-256 символов, затем повтор пароля.')
line('Домены указывайте без порта и пути. Пароль вводится скрыто.')
line('Дождитесь сообщения «Production установлен» и адресов магазина/Admin.')
line('Валюта/локаль: RUB/ru-RU. Демотовары и отправка писем по умолчанию выключены.')
end()
page(2,'Проверка, повтор после сбоя и обслуживание')
heading('5. Проверить установку')
code('docker compose ps')
line('Все семь сервисов должны быть healthy. Замените домены на свои:')
code('''curl -fsS https://api.example.com/health
curl -fsS https://shop.example.com/api/health
curl -I http://shop.example.com''')
line('HTTPS health: HTTP 200. HTTP: перенаправление на HTTPS.')
line('Откройте https://api.example.com/app/ и войдите созданным администратором.')
line('Проверьте витрину, каталог, поиск и корзину после добавления тестового товара.')
heading('Если установка прервалась')
code('''docker compose logs --tail=100 medusa worker storefront proxy
make install-prod''')
line('Исправьте причину и повторите команду с исходными параметрами.')
line('До завершения создания администратора используйте тот же пароль.')
line('Секреты сохраняются; завершенные шаги пропускаются. Повтор уже завершенной')
line('установки ничего не меняет. Не меняйте .env и Compose до завершения.')
line('При ошибке сборки смотрите локальную диагностику:')
code('docker compose build medusa storefront')
line('Не удаляйте volumes, checkpoint или lock для обхода ошибки. После аварийного')
line('завершения процесса оставшийся lock требует ручной проверки.')
heading('6. Подключить SMTP после успешной установки')
line('Откройте .env и измените/добавьте строки с реквизитами своего провайдера:')
code('''nano .env
# Нужные параметры:
# SMTP_HOST=smtp.example.com
# SMTP_PORT=465
# SMTP_USER=ваш_логин
# SMTP_PASSWORD=ваш_пароль
# SMTP_FROM_EMAIL=shop@example.com
# NOTIFICATION_ENABLED=true''')
line('Строки настроек в .env должны быть без начального #. Используется implicit TLS.')
code('docker compose up -d --wait medusa worker')
line('Проверьте фактическую доставку письма. Реквизиты не передавайте в аргументах.')
heading('7. Обычный запуск и остановка')
code('''docker compose up -d --wait
docker compose down''')
line('Остановка сохраняет данные. Dev-команды make install/init/admin-* здесь не нужны.')
line('Обновление релиза и восстановление выполняются отдельными процедурами.')
heading('Перед открытием для покупателей')
line('Проверьте SMTP, заказ, права роли БД, продление TLS и внешние правила доступа.')
line('Настройте off-site бэкапы и испытайте восстановление (нужны age, tar, Python 3).')
line('Успех установщика не заменяет приемку VPS. Полный список: docs/production.md.')
end();c.save();print('Updated PDF: 2 pages')
