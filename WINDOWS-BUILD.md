# Windows staging app

Open [Build Windows exam app](https://github.com/asilxojaqodirov-art/jamals-exam-demo/actions/workflows/build-windows.yml) and choose the successful run for `manager-demo-clean`. In **Artifacts**, download **jamals-exam-windows-staging** and extract the ZIP. A Tauri build produces an NSIS installer ending in **.exe**. A fallback build contains **JamalsExam.exe** and its supporting files. Keep the fallback directory together.

On the school PC, install or run the extracted application. Microsoft Edge WebView2 Runtime and access to the staging exam server are required. Enter an unused staging exam code. Grant camera and microphone access and choose the exam application window when Windows asks what to share.

The installer comes from staging CI. Follow the school's software installation policy if Windows blocks the download or launch.
