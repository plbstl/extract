import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { createBrowserRouter, RouterProvider } from "react-router"

import "@workspace/ui/globals.css"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { DocumentPage, VersionPage } from "@/routes/document.tsx"
import { DocumentsPage } from "@/routes/documents.tsx"

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 1000, retry: 1 } },
})

const router = createBrowserRouter([
  { path: "/", element: <DocumentsPage /> },
  { path: "/documents/:id", element: <DocumentPage /> },
  { path: "/documents/:id/versions/:number", element: <VersionPage /> },
])

const root = document.getElementById("root")
if (!root) throw new Error("index.html has no #root element")

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>
)
