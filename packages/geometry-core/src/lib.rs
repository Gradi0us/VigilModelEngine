/// Ratio of the current length of an edge to its rest length. Degenerate rest
/// edges have no meaningful stretch and return zero for exclusion from QA.
#[no_mangle]
pub extern "C" fn edge_stretch(rx: f64, ry: f64, rz: f64, x: f64, y: f64, z: f64) -> f64 {
    let rest_squared = rx * rx + ry * ry + rz * rz;
    if rest_squared <= 1e-18 {
        return 0.0;
    }
    ((x * x + y * y + z * z) / rest_squared).sqrt()
}

#[cfg(test)]
mod tests {
    use super::edge_stretch;
    #[test]
    fn rotations_preserve_edge_lengths() {
        assert_eq!(edge_stretch(3.,4.,0.,0.,3.,4.), 1.);
    }
    #[test]
    fn reports_stretch_and_degeneracy() {
        assert_eq!(edge_stretch(0.,1.,0.,0.,3.,0.), 3.);
        assert_eq!(edge_stretch(0.,0.,0.,1.,2.,3.), 0.);
    }
}
