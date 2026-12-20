const WIDTH: usize = 12;
const CHUNK: usize = 2048;
const BINS: usize = 32;
static mut INPUT: [[f64; 11]; CHUNK] = [[0.0; 11]; CHUNK];
static mut STATS: Vec<[f64; WIDTH]> = Vec::new();

#[no_mangle]
pub extern "C" fn input() -> *mut f64 {
    core::ptr::addr_of_mut!(INPUT).cast()
}

#[no_mangle]
pub fn init(groups: usize) -> *const f64 {
    unsafe {
        STATS = vec![[0.0; WIDTH]; groups];
        (*core::ptr::addr_of!(STATS)).as_ptr().cast()
    }
}

fn tally(out: &mut [f64; WIDTH], row: &[f64; 11]) {
    out[0] += 1.0;
    for j in 1..=5 {
        out[j] += row[j + 2];
    }
    if row[10] == 1.0 {
        out[6] += 1.0;
    } else if row[8] >= 0.0 {
        out[7] += 1.0;
        out[8] += row[8];
        out[9] += row[9];
    } else {
        out[10] += 1.0;
        out[11] += row[7];
    }
}

#[no_mangle]
pub fn accumulate(count: usize, models: usize, projects: usize, cells: usize) {
    let stats = unsafe { &mut *core::ptr::addr_of_mut!(STATS) };
    let rows = unsafe { &*core::ptr::addr_of!(INPUT) };
    let series = 1 + models + projects;
    let heat = series + BINS;
    let project_series = heat + cells;
    for row in &rows[..count] {
        let t = row[0].clamp(0.0, 1.0);
        let model = row[1] as usize;
        let project = row[2] as usize;
        let bin = ((t * BINS as f64) as usize).min(BINS - 1);
        let cell = ((t * cells as f64) as usize).min(cells - 1);
        for key in [0, 1 + model, 1 + models + project, series + bin,
                    heat + cell, project_series + project * BINS + bin] {
            tally(&mut stats[key], row);
        }
    }
}
