from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
import textwrap
pdfmetrics.registerFont(TTFont('Arial','/System/Library/Fonts/Supplemental/Arial.ttf'))
pdfmetrics.registerFont(TTFont('ArialBold','/System/Library/Fonts/Supplemental/Arial Bold.ttf'))
pdfmetrics.registerFont(TTFont('Mono','/System/Library/Fonts/Supplemental/Courier New.ttf'))
c=canvas.Canvas('output/pdf/enable-admin-backups.pdf',pagesize=(595.28,841.89))
c.setTitle('Включение резервных копий через Admin')
y=796

def line(t,size=10,font='Arial',color='#263246',step=15):
 global y
 c.setFont(font,size);c.setFillColor(HexColor(color));c.drawString(42,y,t);y-=step

def title(t):
 global y
 y-=9;line(t,12,'ArialBold',step=20)
def code(lines):
 global y
 n=len(lines);c.setFillColor(HexColor('#f0f3f7'));c.roundRect(38,y-n*13-4,519,n*13+12,5,fill=1,stroke=0)
 for t in lines:line(t,8.5,'Mono',step=13)
 y-=12

line('Бэкапы через Admin',23,'ArialBold',step=28)
line('Локальный магазин • macOS + Docker Desktop',10,color='#657187',step=20)
line('Команды выполняются из корня проекта. Магазин должен быть установлен.')
title('1. Установить age и подготовить ключ')
code(['brew install age','mkdir -p "$HOME/.config/headless-template-backup"','chmod 700 "$HOME/.config/headless-template-backup"'])
line('Только если ключа ещё нет:')
code(['age-keygen -o "$HOME/.config/headless-template-backup/identity.txt"','chmod 600 "$HOME/.config/headless-template-backup/identity.txt"'])
line('Сохраните защищённую копию identity.txt вне компьютера. Старый ключ не заменяйте.')
title('2. Получить ID администратора и публичный ключ')
code(['make admin-list','age-keygen -y "$HOME/.config/headless-template-backup/identity.txt"'])
line('Скопируйте ID user_... и публичный ключ age1... из вывода.')
title('3. Сгенерировать отдельный токен')
code(["node -e 'console.log(require(\"node:crypto\").randomBytes(32).toString(\"base64url\"))'"])
line('Скопируйте результат в BACKUP_RUNNER_TOKEN. Не пересылайте токен в чат.')
title('4. Изменить существующие строки в корневом .env')
code(['BACKUP_ADMIN_ENABLED=true','BACKUP_ADMIN_USER_IDS=user_...','BACKUP_RUNNER_URL=http://host.docker.internal:9871','BACKUP_RUNNER_TOKEN=вставьте_токен_из_шага_3','BACKUP_RECIPIENT=age1...'])
line('Подставьте свои значения. Приватный ключ age в .env не добавляйте.')
title('5. Применить настройки и запустить исполнитель')
code(['make up','make backup-admin'])
line('Оставьте терминал исполнителя открытым. Если он уже работает как LaunchAgent,')
line('вместо make backup-admin перезапустите существующий сервис:')
code(['launchctl kickstart -k gui/$(id -u)/com.headless-template.backup-admin'])
title('6. Проверить в Admin')
line('Обновите страницу «Резервные копии» → «Создать бэкап» → подтвердите.')
line('Дождитесь статуса «Готово» и скачайте архив. При ошибке проверьте терминал runner.')
line('По умолчанию архивы: ../headless-template-backups/ (для каталога headless-template).')
line('Создание копии ручное; расписание не включается. Проверьте восстановление отдельно.')
c.setStrokeColor(HexColor('#dbe1e9'));c.line(42,37,553,37)
c.setFont('Arial',8);c.setFillColor(HexColor('#657187'));c.drawString(42,24,'eCommerce Starter Kit • Краткая инструкция • 21.12.2026');c.drawRightString(553,24,'1 / 1')
assert y>42,y
c.save()
print('Final text baseline:',y)
