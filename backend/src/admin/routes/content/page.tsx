import { defineRouteConfig } from "@medusajs/admin-sdk"
import { useNavigate } from "react-router-dom"
import { Container, Heading, Text } from "@medusajs/ui"

/**
 * UI Route Medusa Admin: раздел «Контент» (этап 7.7).
 *
 * Один пункт сайдбара с внутренними дочерними маршрутами — минимальный
 * штатный вариант группировки: defineRouteConfig в Medusa 2.23 не
 * поддерживает произвольные секции сайдбара (только nested под
 * /orders|/products|/inventory|/customers|/promotions|/price-lists —
 * проверено по admin-shared 2.23). Семь разделов — семь дочерних
 * UI Routes; сайдбар ядра не модифицируется.
 */

/** Иконка раздела (inline-SVG в стиле иконок Medusa Admin). */
const ContentIcon = () => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    width="20"
    height="20"
  >
    <path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h4l1 2h6A1.5 1.5 0 0 1 17 6.5v9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15.5v-11Z" />
    <path d="M7 10.5h6M9.5 10.5V14" />
  </svg>
)

export const config = defineRouteConfig({
  label: "Контент",
  icon: ContentIcon,
})

interface SectionLink {
  title: string
  description: string
  path: string
}

const SECTIONS: SectionLink[] = [
  {
    title: "Страницы",
    description: "Информационные страницы: о магазине, доставка, оплата, политика",
    path: "/content/pages",
  },
  {
    title: "Новости",
    description: "Новости и статьи с обложками, рубриками и анонсами",
    path: "/content/news",
  },
  {
    title: "Категории новостей",
    description: "Рубрики новостей: порядок и видимость в рубрикаторе",
    path: "/content/news-categories",
  },
  {
    title: "Баннеры",
    description: "Баннеры витрины: изображения, ссылки и расписание показа",
    path: "/content/banners",
  },
  {
    title: "Главная страница",
    description: "Hero-блок и блоки контента главной страницы",
    path: "/content/home",
  },
  {
    title: "Навигация",
    description: "Меню шапки и подвала: пункты, вложенность, порядок",
    path: "/content/navigation",
  },
  {
    title: "Настройки сайта",
    description: "Логотип, favicon, контакты, соцсети, реквизиты, SEO",
    path: "/content/site-settings",
  },
]

const ContentLandingPage = () => {
  const navigate = useNavigate()

  return (
    <div className="flex flex-col gap-y-4">
      <Container className="p-4">
        <Heading level="h2">Контент</Heading>
        <Text className="text-ui-fg-subtle" size="small">
          Информационный контент витрины: страницы, новости, баннеры, главная,
          меню и настройки сайта. Черновики скрыты с витрины до публикации.
        </Text>
      </Container>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SECTIONS.map((section) => (
          <Container
            key={section.path}
            className="cursor-pointer p-4 transition-colors hover:bg-ui-bg-subtle"
            onClick={() => navigate(section.path)}
            data-testid={`content-section-${section.path.split("/").pop()}`}
          >
            <Heading level="h3">{section.title}</Heading>
            <Text className="text-ui-fg-subtle" size="small">
              {section.description}
            </Text>
          </Container>
        ))}
      </div>
    </div>
  )
}

export default ContentLandingPage
