import { mountJftPractice } from './jft-a2/app.js?v=20261207-test-student';

const host = document.getElementById('jftPracticeHost');
const form = document.getElementById('login-form');
const dialog = document.getElementById('login');
const status = document.getElementById('portal-status');
const loginStatus = document.getElementById('login-status');
const accountButton = document.getElementById('account');
const teacherLink = document.getElementById('teacher-link');
const teacherPortal = document.body.dataset.portal === 'teacher';
const hasAccess = user => teacherPortal
  ? user?.app_metadata?.jft_role === 'teacher'
  : backend.hasJftAccess(user);
let controller;
let activeUser;
let backend;

function mount(user) {
  if (controller && activeUser?.id === user?.id &&
      activeUser?.app_metadata?.jft_role === user?.app_metadata?.jft_role) return;
  activeUser = user;
  if (teacherLink) teacherLink.hidden = user?.app_metadata?.jft_role !== 'teacher';
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  const connection = user ? backend.connectJft(user) : {};
  accountButton.textContent = user ? 'Đăng xuất' : 'Đăng nhập';
  status.textContent = user
    ? 'Tài khoản JFT A2 · Kết quả đề dùng chung được lưu khi nộp bài.'
    : 'Đăng nhập tài khoản JFT A2 để vào đề dùng chung.';
  if (teacherPortal) {
    status.textContent = user
      ? 'Chọn Nạp đề JFT để thêm hoặc cập nhật đề dùng chung.'
      : 'Đăng nhập bằng tài khoản giáo viên để quản lý đề JFT A2.';
    if (!user) {
      host.replaceChildren();
      return;
    }
  }
  mountJftPractice(host, { ...connection, signal, sharedExamsOnly: !teacherPortal }).catch(error => {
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
    const email = /^ngoc@1999$/i.test(login) ? 'ngoc1999@jft.ikigai.invalid' : /^(?:hocsinh(?:0[1-9]|10)|testjfta2|lyvm\.vinacom)$/i.test(login)
      ? login.toLowerCase() + '@jft.ikigai.invalid'
      : login;
    const { data, error } = await backend.supabase.auth.signInWithPassword({
      email, password: form.elements.password.value,
    });
    if (error) throw new Error('Đăng nhập thất bại. Kiểm tra tên đăng nhập hoặc email và mật khẩu rồi thử lại.');
    if (!hasAccess(data.user)) {
      await backend.supabase.auth.signOut({ scope: 'local' });
      throw new Error(teacherPortal
        ? 'Tài khoản này chưa được cấp quyền giáo viên.'
        : 'Tài khoản này chưa được cấp quyền vào phòng JFT A2.');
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
  backend = await import('./jft-a2/backend.js?v=20261209-full-student');
  accountButton.disabled = false;
  backend.supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user;
    mount(hasAccess(user) ? user : undefined);
  });
} catch {
  status.textContent = 'Chưa tải được dịch vụ đăng nhập JFT A2. Hãy tải lại trang để thử lại.';
}
