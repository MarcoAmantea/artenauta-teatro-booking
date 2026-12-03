import { publicUrl } from '../lib/brand.mjs';
import { useEffect } from 'react';

function updateMeta(selector, attrs) {
  let element = document.head.querySelector(selector);

  if (!element) {
    const tagName = selector.startsWith('link') ? 'link' : selector.startsWith('script') ? 'script' : 'meta';
    element = document.createElement(tagName);

    if (tagName === 'meta') {
      if (attrs.name) element.setAttribute('name', attrs.name);
      if (attrs.property) element.setAttribute('property', attrs.property);
    }

    if (tagName === 'link' && attrs.rel) {
      element.setAttribute('rel', attrs.rel);
    }

    if (tagName === 'script') {
      element.type = 'application/ld+json';
      element.setAttribute('data-seo-schema', 'true');
    }

    document.head.appendChild(element);
  }

  Object.entries(attrs).forEach(([key, value]) => {
    if (key === 'children') {
      element.textContent = value;
    } else {
      element.setAttribute(key, value);
    }
  });

  return element;
}

export default function Seo({
  title,
  description,
  url = publicUrl(),
  image = publicUrl('/logo-compagnia.png'),
  noindex = false,
  jsonLd,
}) {
  useEffect(() => {
    const previousTitle = document.title;
    const previousDescription =
      document.head.querySelector('meta[name="description"]')?.getAttribute('content') || '';

    document.title = title;
    updateMeta('meta[name="description"]', { name: 'description', content: description });
    updateMeta('meta[name="robots"]', {
      name: 'robots',
      content: noindex ? 'noindex, nofollow' : 'index, follow',
    });
    updateMeta('link[rel="canonical"]', { rel: 'canonical', href: url });

    updateMeta('meta[property="og:locale"]', { property: 'og:locale', content: 'it_IT' });
    updateMeta('meta[property="og:type"]', { property: 'og:type', content: 'website' });
    updateMeta('meta[property="og:title"]', { property: 'og:title', content: title });
    updateMeta('meta[property="og:description"]', {
      property: 'og:description',
      content: description,
    });
    updateMeta('meta[property="og:url"]', { property: 'og:url', content: url });
    updateMeta('meta[property="og:site_name"]', {
      property: 'og:site_name',
      content: 'Teatro Comunale Diana',
    });
    updateMeta('meta[property="og:image"]', { property: 'og:image', content: image });

    updateMeta('meta[name="twitter:card"]', {
      name: 'twitter:card',
      content: 'summary_large_image',
    });
    updateMeta('meta[name="twitter:title"]', { name: 'twitter:title', content: title });
    updateMeta('meta[name="twitter:description"]', {
      name: 'twitter:description',
      content: description,
    });
    updateMeta('meta[name="twitter:image"]', { name: 'twitter:image', content: image });

    let schemaElement = null;
    if (jsonLd) {
      schemaElement = updateMeta('script[data-seo-schema="true"]', {
        'data-seo-schema': 'true',
        children: JSON.stringify(jsonLd),
      });
    }

    return () => {
      document.title = previousTitle;
      updateMeta('meta[name="description"]', {
        name: 'description',
        content: previousDescription,
      });

      if (schemaElement?.parentNode) {
        schemaElement.parentNode.removeChild(schemaElement);
      }
    };
  }, [title, description, url, image, noindex, jsonLd]);

  return null;
}
