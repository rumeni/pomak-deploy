import { useEffect } from 'react'

/** Sets the tab title and the description search engines and link previews show. */
export function usePageMeta(title: string, description: string) {
  useEffect(() => {
    const previous = document.title
    document.title = title
    const tag = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    const before = tag?.content
    if (tag) tag.content = description
    return () => {
      document.title = previous
      if (tag && before !== undefined) tag.content = before
    }
  }, [title, description])
}
