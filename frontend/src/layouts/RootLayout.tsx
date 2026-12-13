import { Outlet } from 'react-router'
import { MaterialProvider } from '../context/MaterialProvider'

function RootLayout() {
  return (
    <MaterialProvider>
      <Outlet />
    </MaterialProvider>
  )
}

export default RootLayout
