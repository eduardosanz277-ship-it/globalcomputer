/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      // /catalog a secas no tiene página (404 verificado en la vuelta SEO 2);
      // los listados reales viven en /catalog/<slug> y NO se tocan: esta
      // regla es exacta, sin comodín. El catálogo general es /products.
      {
        source: "/catalog",
        destination: "/products",
        permanent: true,
      },
      {
        source: "/auth/login",
        destination: "/login",
        permanent: true,
      },
      {
        source: "/auth/register",
        destination: "/register",
        permanent: true,
      },
      // El menú «Sistemas de seguridad» se eliminó (2026-12-01): sus fichas
      // pasan a ser filtros del catálogo principal y las URLs viejas
      // aterrizan en /products.
      {
        source: "/security-system",
        destination: "/products",
        permanent: true,
      },
      {
        source: "/security-system/:general",
        destination: "/products",
        permanent: true,
      },
      {
        source: "/security-system/:general/:specific",
        destination: "/products",
        permanent: true,
      },
      // Slugs de producto renombrados (correcciones de identidad y de
      // marca, 2026-12-02 y ss.): la URL vieja quedó muerta (404) porque
      // la ficha resuelve por `products.slug` exacto y no había tabla de
      // redirecciones. Investigación 404 del 2026-12-17: las 18 URLs
      // viejas devolvían 404 con el producto activo; cada una redirige
      // permanente a su slug actual. Si un slug vuelve a cambiar, su URL
      // anterior se agrega aquí en el mismo cambio.
      {
        source:
          "/products/uniview-8-channel-surveillance-kit-with-6-x-4mp-dual-light-cameras-and-2tb-hdd",
        destination:
          "/products/uniview-8-channel-surveillance-kit-with-6-x-4mp-dual-light-cameras",
        permanent: true,
      },
      {
        source:
          "/products/ajax-bl8mp2-8w-8mp-wired-ip-4k-wdr-bullet-camera-with-100-100-viewing-angle-2-8mm-lens-white",
        destination:
          "/products/ajax-bl8mp2-8w-8mp-wired-ip-4k-wdr-bullet-camera-with-100-110-viewing-angle-2-8mm-lens-white",
        permanent: true,
      },
      {
        source:
          "/products/hikvision-ds-2cd2047g2-l-kit-de-seguridad-ip-poe-de-16-canales-con-c-maras-ds-2cd2087g2-lu-y-grabador-ds-7616ni-m2-16p",
        destination:
          "/products/hikvision-ds-2cd2087g2-lu-kit-de-seguridad-ip-poe-de-16-canales-con-c-maras-ds-2cd2087g2-lu-y-grabador-ds-7616ni-m2-16p",
        permanent: true,
      },
      {
        source:
          "/products/hikvision-ds-2cd2183g2-i-kit-de-seguridad-ip-poe-de-16-canales-con-c-maras-ds-2cd2183g2-is-y-grabador-ds-7616ni-k2-16p",
        destination:
          "/products/hikvision-ds-2cd2183g2-is-kit-de-seguridad-ip-poe-de-16-canales-con-c-maras-ds-2cd2183g2-is-y-grabador-ds-7616ni-k2-16p",
        permanent: true,
      },
      {
        source:
          "/products/hikvision-ds-2cd2343g0-iu-kit-de-seguridad-ip-poe-de-16-canales-con-c-maras-ds-2cd2343g2-iu-y-grabador-ds-7616ni-q2-16p",
        destination:
          "/products/hikvision-ds-2cd2343g2-iu-kit-de-seguridad-ip-poe-de-16-canales-con-c-maras-ds-2cd2343g2-iu-y-grabador-ds-7616ni-q2-16p",
        permanent: true,
      },
      {
        source:
          "/products/hikvision-ds-2cd2343g2-lu-kit-de-seguridad-ip-poe-de-8-canales-con-c-maras-ds-2cd2383g2-iu-y-grabador-ds-7608nxi-k2-8p",
        destination:
          "/products/hikvision-ds-2cd2383g2-iu-kit-de-seguridad-ip-poe-de-8-canales-con-c-maras-ds-2cd2383g2-iu-y-grabador-ds-7608nxi-k2-8p",
        permanent: true,
      },
      {
        source:
          "/products/hikvision-ds-2ce76h0t-it3f-kit-de-seguridad-turbo-hd-anal-gico-de-16-canales-con-c-maras-ds-2ce78h0t-it3f",
        destination:
          "/products/hikvision-ds-2ce78h0t-it3f-kit-de-seguridad-turbo-hd-anal-gico-de-16-canales-con-c-maras-ds-2ce78h0t-it3f-y-grabador-ids-7216huhi-m2-s",
        permanent: true,
      },
      {
        source:
          "/products/hikvision-ds-2ce16h8t-it3f-hikvision-5mp-bullet-ds-2ce16h8t-it3f-outdoor-ir-2-8mm-40m-exir-2-0-new-2020",
        destination:
          "/products/hikvision-ds-2ce16h8t-it3f-hikvision-5mp-bullet-ds-2ce16h8t-it3f-outdoor-ir-2-8mm-60m-exir-2-0-new-2020",
        permanent: true,
      },
      {
        source: "/products/ocb-290m-s8-monitor-interior",
        destination: "/products/dnake-290m-s8-monitor-interior",
        permanent: true,
      },
      {
        source: "/products/ocb-902d-b6-estaci-n-de-puerta",
        destination: "/products/dnake-902d-b6-estaci-n-de-puerta",
        permanent: true,
      },
      {
        source: "/products/ocb-ac02c-f-terminal-de-control-de-acceso",
        destination: "/products/dnake-ac02c-f-terminal-de-control-de-acceso",
        permanent: true,
      },
      {
        source: "/products/ocb-ac02c-s-terminal-de-control-de-acceso",
        destination: "/products/dnake-ac02c-s-terminal-de-control-de-acceso",
        permanent: true,
      },
      {
        source: "/products/ocb-c112a-estaci-n-de-puerta",
        destination: "/products/dnake-c112a-estaci-n-de-puerta",
        permanent: true,
      },
      {
        source:
          "/products/hikvision-ds-2ce72df3t-f-hikvision-2mp-colorvu-full-time-color-dome-camera-hd-analog-wdr-3",
        destination:
          "/products/hikvision-2-mp-colorvu-fixed-turret-camera-with-40-m-white-light-and-130-db-true-wdr-ds-2ce72df3t-f",
        permanent: true,
      },
      {
        source:
          "/products/hikvision-ds-2ce76h0t-it3f-2-8mm-5mp-dome-camera-turbohd-analog-outdoor-ir-ds-2ce76h0t-it3f-2-8mm",
        destination:
          "/products/hikvision-ds-2ce76h0t-it3f-2-8mm-5mp-turret-camera-turbohd-analog-outdoor-ir-ds-2ce76h0t-it3f-2-8mm",
        permanent: true,
      },
      {
        source:
          "/products/uniview-4mp-fixed-dome-network-camera-poe-ip67-icr",
        destination:
          "/products/uniview-4mp-fixed-eyeball-network-camera-poe-ip67-icr",
        permanent: true,
      },
      {
        source: "/products/fiberhome-lpsc-220j-c104-c-mara-domo",
        destination:
          "/products/fiberhome-lpsc-220j-c104-cierre-de-empalme-de-fibra-optica",
        permanent: true,
      },
      {
        source: "/products/fiberhome-lpsc320-h8-c-mara-domo",
        destination:
          "/products/fiberhome-lpsc320-h8-cierre-de-empalme-de-fibra-optica",
        permanent: true,
      },
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "20mb",
    },
    // 404 global con marca (app/global-not-found.tsx): sin esta bandera,
    // las URLs raíz fuera de los dos árboles de layout muestran el 404
    // de fábrica de Next. Revisión UI 2026-12-14.
    globalNotFound: true,
  },
  images: {
    // AVIF primero (≈20–30 % menos que WebP); el navegador sin soporte recibe WebP.
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
    ],
  },
};

export default nextConfig;
