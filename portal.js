import { mountJftPractice } from './jft-a2/app.js';

const host = document.getElementById('jftPracticeHost');
const form = document.getElementById('login-form');
const dialog = document.getElementById('login');
const status = document.getElementById('portal-status');
const loginStatus = document.getElementById('login-status');
const accountButton = document.getElementById('account');
let controller;
let activeUser;
let backend;

function mount(user) {
  if (controller && activeUser?.id === user?.id &&
      activeUser?.app_metadata?.jft_role === user?.app_metadata?.jft_role) return;
  activeUser = user;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  const connection = user ? backend.connectJft(user) : {};
  accountButton.textContent = user ? 'Đăng xuất' : 'Đăng nhập';
  status.textContent = user
    ? 'Tài khoản JFT A2 · Kết quả đề dùng chung được lưu khi nộp bài.'
    : 'Đăng nhập tài khoản JFT A2 để vào đề dùng chung. Bạn có thể thử bài mẫu bên dưới.';
  mountJftPractice(host, { ...connection, signal }).catch(error => {
    if (!signal.aborted) status.textContent = 'Không mở được phòng luyện thi: ' + error.message;
  });
}

window.addEventListener('pagehide', () => controller?.abort());
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  controller = undefined;
  mount(activeUser);
});

document.getElementById('close-login').onclick = () => dialog.close();
accountButton.onclick = async () => {
  if (!backend) return;
  if (!activeUser) {
    loginStatus.textContent = '';
    dialog.showModal();
    return;
  }
  const { error } = await backend.supabase.auth.signOut({ scope: 'local' });
  if (error) status.textContent = 'Chưa đăng xuất được. Hãy thử lại.';
};

form.onsubmit = async event => {
  event.preventDefault();
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  loginStatus.textContent = 'Đang xác thực…';
  try {
    const login = form.elements.login.value.trim();
    const email = /^hocsinh(?:0[1-9]|10)$/i.test(login)
      ? login.toLowerCase() + '@jft.ikigai.invalid'
      : login;
    const { data, error } = await backend.supabase.auth.signInWithPassword({
      email, password: form.elements.password.value,
    });
    if (error) throw new Error('Đăng nhập thất bại. Kiểm tra tên đăng nhập hoặc email và mật khẩu rồi thử lại.');
    if (!backend.hasJftAccess(data.user)) {
      await backend.supabase.auth.signOut({ scope: 'local' });
      throw new Error('Tài khoản này chưa được cấp quyền vào phòng JFT A2.');
    }
    form.reset();
    dialog.close();
  } catch (error) {
    loginStatus.textContent = error.message;
  } finally {
    form.elements.password.value = '';
    submit.disabled = false;
  }
};

mount();
try {
  backend = await import('./jft-a2/backend.js');
  accountButton.disabled = false;
  backend.supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user;
    mount(backend.hasJftAccess(user) ? user : undefined);
  });
} catch {
  status.textContent = 'Chưa tải được dịch vụ đăng nhập JFT A2. Hãy tải lại trang để thử lại.';
}
