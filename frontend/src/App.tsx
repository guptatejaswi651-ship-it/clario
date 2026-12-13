import { BrowserRouter, Route, Routes } from 'react-router'
import RootLayout from './layouts/RootLayout'
import DiagnosticPage from './pages/DiagnosticPage'
import GetStartedPage from './pages/GetStartedPage'
import HomePage from './pages/HomePage'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<RootLayout />}>
          <Route index element={<HomePage />} />
          <Route path="get-started" element={<GetStartedPage />} />
          <Route path="diagnostic" element={<DiagnosticPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
