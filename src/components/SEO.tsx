import React, { useEffect } from 'react';

export interface SEOProps {
  title?: string;
  description?: string;
  canonicalUrl?: string;
  ogType?: string;
  ogImage?: string;
  jsonLd?: Record<string, any>;
}

export const SEO: React.FC<SEOProps> = ({
  title = 'NEXVORA ERP — AI-Powered Business Operating System',
  description = 'Unified multi-tenant enterprise operating system with GST invoicing, double-entry accounting, multi-unit inventory, autopilot self-healing, and RBAC security.',
  canonicalUrl,
  ogType = 'website',
  ogImage,
  jsonLd,
}) => {
  useEffect(() => {
    // Update Page Title
    const fullTitle = title.includes('NEXVORA') ? title : `${title} | NEXVORA ERP`;
    document.title = fullTitle;

    // Helper to update or create meta tag
    const updateMetaTag = (attribute: 'name' | 'property', attrValue: string, contentValue: string) => {
      let element = document.querySelector(`meta[${attribute}="${attrValue}"]`) as HTMLMetaElement | null;
      if (!element) {
        element = document.createElement('meta');
        element.setAttribute(attribute, attrValue);
        document.head.appendChild(element);
      }
      element.setAttribute('content', contentValue);
    };

    // Update Meta Description & OpenGraph / Twitter Cards
    updateMetaTag('name', 'description', description);
    updateMetaTag('property', 'og:title', fullTitle);
    updateMetaTag('property', 'og:description', description);
    updateMetaTag('property', 'og:type', ogType);
    updateMetaTag('name', 'twitter:card', 'summary_large_image');
    updateMetaTag('name', 'twitter:title', fullTitle);
    updateMetaTag('name', 'twitter:description', description);

    if (ogImage) {
      updateMetaTag('property', 'og:image', ogImage);
      updateMetaTag('name', 'twitter:image', ogImage);
    }

    // Dynamic Canonical Link
    const targetUrl = canonicalUrl || (typeof window !== 'undefined' ? window.location.href : '');
    if (targetUrl) {
      updateMetaTag('property', 'og:url', targetUrl);
      let canonicalLink = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
      if (!canonicalLink) {
        canonicalLink = document.createElement('link');
        canonicalLink.setAttribute('rel', 'canonical');
        document.head.appendChild(canonicalLink);
      }
      canonicalLink.setAttribute('href', targetUrl);
    }

    // Schema.org Structured Data (JSON-LD)
    const scriptId = 'nexvora-seo-jsonld';
    let scriptTag = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (jsonLd) {
      if (!scriptTag) {
        scriptTag = document.createElement('script');
        scriptTag.id = scriptId;
        scriptTag.type = 'application/ld+json';
        document.head.appendChild(scriptTag);
      }
      scriptTag.textContent = JSON.stringify(jsonLd);
    } else {
      const defaultSchema = {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        'name': 'NEXVORA ERP',
        'applicationCategory': 'BusinessApplication',
        'operatingSystem': 'All',
        'description': description,
        'offers': {
          '@type': 'Offer',
          'price': '389',
          'priceCurrency': 'INR',
        },
      };
      if (!scriptTag) {
        scriptTag = document.createElement('script');
        scriptTag.id = scriptId;
        scriptTag.type = 'application/ld+json';
        document.head.appendChild(scriptTag);
      }
      scriptTag.textContent = JSON.stringify(defaultSchema);
    }
  }, [title, description, canonicalUrl, ogType, ogImage, jsonLd]);

  return null;
};
