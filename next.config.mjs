/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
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
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "20mb",
    },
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
