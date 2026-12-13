import { BrowserRouter, Route, Routes } from 'react-router'
import RootLayout from './layouts/RootLayout'
import DiagnosticPage from './pages/DiagnosticPage'
import GetStartedPage from './pages/GetStartedPage'
import HomePage from './pages/HomePage'
import TutorPage from './pages/TutorPage'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<RootLayout />}>
          <Route index element={<HomePage />} />
          <Route path="get-started" element={<GetStartedPage />} />
          <Route path="diagnostic" element={<DiagnosticPage />} />
          <Route path="tutor" element={<TutorPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
